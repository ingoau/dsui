import { useState } from 'react'
import { QueryClient, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { resources, type Session, type Data, type Resource, type Entry } from '../server/model.ts'
import { createDemo } from './demo.ts'
import { api } from './format.ts'
import { useApp } from './ui'

export function createClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 60_000,
        retry: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        networkMode: 'always',
      },
      mutations: { retry: false, gcTime: 0, networkMode: 'always' },
    },
  })
}

// Keep the existing limit of three concurrent overview requests, including refreshes.
function resourceReader(client: QueryClient) {
  const queue: (() => void)[] = []
  let active = 0
  return async (key: Resource, signal: AbortSignal) => {
    if (active < 3) active++
    else await new Promise<void>((resolve) => queue.push(resolve))
    try {
      signal.throwIfAborted()
      if (key !== 'metrics') return await api<Data[Resource]>(key, {}, signal)
      const [metric] = await api<Data['metrics']>(key, {}, signal)
      const old = client.getQueryData<Data['metrics']>(['resource', key]) ?? []
      const prior = old.at(-1)
      const list = prior && metric.time - prior.time < 4000 ? old.slice(0, -1) : old
      return [...list.filter((m) => m.time > metric.time - 86_400_000), metric]
    } finally {
      const next = queue.shift()
      if (next) next()
      else active--
    }
  }
}

export function useStore(session: Session, interval: number) {
  const client = useQueryClient()
  const [local] = useState(() => (session.mode === 'demo' ? createDemo() : null))
  const [readResource] = useState(() => resourceReader(client))
  const queries = useQueries({
    queries: resources.map((key) => ({
      queryKey: ['resource', key],
      enabled:
        !!local ||
        session.admin !== false ||
        !['users', 'groups', 'connections', 'interfaces', 'logs', 'packages'].includes(key),
      queryFn: ({ signal }: { signal: AbortSignal }) => (local ? local.data[key] : readResource(key, signal)),
      initialData: local?.data[key],
      refetchInterval: local ? (false as const) : key === 'metrics' ? interval * 1000 : 120_000,
    })),
  })
  const data: Partial<Data> = {}
  const errors: Partial<Record<Resource, string>> = {}
  let last = 0
  queries.forEach((query, i) => {
    const key = resources[i]
    if (query.data !== undefined) Object.assign(data, { [key]: query.data })
    if (query.error) errors[key] = query.error.message
    last = Math.max(last, query.dataUpdatedAt)
  })
  const [loading, setRefreshing] = useState(false)

  function invalidate(...queryKey: string[]) {
    return client.invalidateQueries({ queryKey })
  }
  function refresh(key?: Resource) {
    if (key) return invalidate('resource', key)
    setRefreshing(true)
    return Promise.all([
      invalidate('resource'),
      invalidate('files'),
      invalidate('panel'),
      invalidate('detail'),
      invalidate('monitor'),
      invalidate('apps'),
      invalidate('catalog'),
      invalidate('history'),
      invalidate('sharing'),
    ]).finally(() => setRefreshing(false))
  }
  function read(op: string, body: unknown, signal?: AbortSignal) {
    return local ? local.request(op, body) : api(op, body, signal)
  }
  const mutation = useMutation({
    mutationFn: ({ op, body }: { op: string; body: any }) => read(op, body),
    onSuccess(value, { op, body }) {
      if (op === 'fileTask') return // FileActions refreshes after the DSM task finishes.
      if (op === 'save') {
        client.setQueryData(['panel', body.id], value)
        void client.invalidateQueries({ queryKey: ['panel'], type: 'inactive' })
      }
      if (op === 'membership') client.setQueryData(['detail', 'members', body.group, false], value)
      if (['mkdir', 'rename', 'upload', 'createShare'].includes(op)) void invalidate('files')
      if (['createUser', 'createGroup', 'account', 'createShare'].includes(op)) void invalidate('detail')
      void invalidate('resource')
    },
  })
  async function run(op: string, body: any = {}) {
    if (op === 'fileStatus') return read(op, body)
    if (op === 'download') {
      if (local) return local.request(op, body)
      const response = await fetch('/api/download', {
        method: 'POST',
        headers: { 'X-DSUI': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw Error((await response.json()).error)
      return response.blob()
    }
    try {
      return await mutation.mutateAsync({ op, body })
    } finally {
      // Release submitted forms (including uploads and new-account passwords).
      mutation.reset()
    }
  }
  return { data, errors, read, run, refresh, last, loading }
}

export function useDirectory(path: string, enabled = true) {
  const { read, session } = useApp()
  return useQuery<Entry[]>({
    queryKey: ['files', path],
    queryFn: ({ signal }) => read('files', { path }, signal),
    refetchInterval: session.mode === 'live' ? 120_000 : false,
    enabled,
  })
}

export function usePanel(id: string) {
  const { read } = useApp()
  return useQuery<Record<string, any>>({
    queryKey: ['panel', id],
    queryFn: ({ signal }) => read('panel', { id }, signal),
  })
}

export function useDetail(op: string, name: string, groups: boolean) {
  const { read } = useApp()
  return useQuery({
    queryKey: ['detail', op, name, groups],
    queryFn: ({ signal }) => read(op, { name, groups }, signal),
    staleTime: 0,
  })
}
