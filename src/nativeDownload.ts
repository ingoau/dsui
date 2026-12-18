// Hand the response to the browser's download manager before any bytes arrive.
// The server supplies the filename in Content-Disposition.
export function nativeDownload(route: 'fileDownload' | 'publicShareDownload', ticket: string) {
  if (typeof ticket !== 'string' || !ticket) throw Error('Could not start the download.')
  const a = document.createElement('a')
  a.href = '/api/' + route + '/' + encodeURIComponent(ticket)
  a.download = ''
  a.referrerPolicy = 'no-referrer'
  document.body.append(a)
  a.click()
  a.remove()
}
