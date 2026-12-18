# Setting up DSUI

DSUI connects to one NAS. Run it on a host that can reach DSM, then sign in with a DSM account and a two-factor code if prompted. Leave `DSM_URL` unset to use the demo. You can also choose **Explore demo** on the sign-in page.

## Run the published image

Use Docker on Linux with AMD64 or ARM64. This example assigns an unused port on the Docker host's loopback interface. Replace the example URL with the HTTPS origin of your NAS, including the port and no path.

```sh
image=ghcr.io/ingoau/dsui:v0.1.1
docker pull "$image"
id=$(docker run --detach --rm --init --read-only --memory=512m \
  --security-opt no-new-privileges:true \
  --publish 127.0.0.1::8080 \
  --env DSM_URL=https://diskstation.example.org:5001 \
  "$image")
docker port "$id" 8080/tcp
```

Open `http://` followed by the printed address on the Docker host. Stop the container with `docker stop "$id"`. To upgrade, pull the desired version and recreate the container with the same settings. For persistent installations, keep the settings in Compose.

If GHCR requires authentication, use [GitHub's registry login instructions](https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-container-registry#authenticating-to-the-container-registry) with an account that has package read access, or build from the public source below.

## Run with Docker Compose

Use Docker Compose v2. The supplied [Compose file](../compose.yaml) builds from source and binds only to loopback. To use a published image with the same settings, replace `build: .` with `image: ghcr.io/ingoau/dsui:v0.1.1` in your local copy and omit `--build`.

```sh
git clone https://github.com/ingoau/dsui.git
cd dsui
```

Create `.env` beside `compose.yaml` and adapt the example to your network. Keep NAS passwords out of this file.

```dotenv
COMPOSE_PROJECT_NAME=dsui-home
DSM_URL=https://diskstation.example.org:5001
# Optional, for browsers that reach DSM through a different hostname
DSM_PUBLIC_URL=https://nas.example.org
```

```sh
docker compose config --quiet
docker compose up --build -d
docker compose port dsui 8080
```

Open the reported loopback address as above. Use `docker compose logs dsui` to diagnose startup problems. After changing configuration or a mounted file, run `docker compose up -d --force-recreate`. Stop with `docker compose down`. There is no application database. Browser preferences stay on each device. Restarting DSUI ends active sessions.

## Configuration reference

| Variable | Default | Purpose |
| --- | --- | --- |
| `DSM_URL` | Unset | DSM origin, such as `https://diskstation.example.org:5001`. An empty value selects demo mode. |
| `DSM_PUBLIC_URL` | `DSM_URL` | Browser-facing DSM origin for links and application portals, e.g. `https://nas.example.org`. The server continues to use `DSM_URL`. |
| `ALLOW_HTTP_DSM` | `false` | Set to `true` only for an isolated test network. HTTP sends DSM credentials unencrypted. |
| `PUBLIC_ORIGIN` | HTTP request host | Exact external DSUI origin, including scheme and any nonstandard port. Required behind HTTPS. Omit paths and trailing slashes. |
| `DSUI_PUBLIC_ORIGIN` | `PUBLIC_ORIGIN` | Optional dedicated origin for guest links. |
| `DSUI_PUBLIC_SHARE_KEY` | Generated at startup | Private random string of at least 32 characters. An absent or shorter key makes links temporary. |
| `DSM_CERT_FILE` | Unset | Path inside the container to a verified PEM CA or leaf certificate. The TLS override sets `/run/dsm.crt`. |
| `DSM_TLS_NAME` | NAS hostname | Name to verify on the DSM certificate when a custom certificate is loaded. The TLS override defaults to `synology`. |
| `DSUI_POLICY_FILE` | Unset | In-container path to the account policy. The policy override sets `/run/dsui-policy.json`. |
| `HOST`, `PORT` | `0.0.0.0`, `8080` | Node listener inside the container. Leave these unchanged with the supplied Compose port mapping. |
| `APP_PORT` | `0` | Compose host port. Zero assigns a free port. Choose a free fixed port for a reverse proxy. |
| `COMPOSE_PROJECT_NAME` | Directory name | Give separate checkouts different names to isolate their containers and networks. |
| `COMPOSE_FILE` | `compose.yaml` | Compose files to merge. The Linux examples below use colons between paths. |

The supplied Compose files set listener and file paths internally. Use their overrides for the mounts. With plain Docker, pass equivalent variables with `--env` and files with read-only bind mounts. Ensure the container's unprivileged `node` user can read them.

## HTTPS and private certificates

There are two connections to configure.

- **Browser to DSUI.** For other devices, put an HTTPS reverse proxy in front of the loopback port. Set `PUBLIC_ORIGIN=https://dsui.example.org` and preserve the original Host header. Allow enough request time and body size for large file transfers. An “Invalid origin” error usually means the browser address differs from this setting.
- **DSUI to DSM.** For a private certificate, verify its fingerprint independently and save its PEM certificate or CA as `dsm.crt` next to `compose.yaml`. Set `DSM_TLS_NAME` to the certificate's DNS name. The connection URL may then use a LAN IP. Replace a pinned leaf certificate when DSM renews it.

Add these settings to `.env` for the private certificate example.

```dotenv
COMPOSE_FILE=compose.yaml:compose.tls.yaml
DSM_TLS_NAME=diskstation.example.org
```

To use both a private certificate and the account policy below, use `COMPOSE_FILE=compose.yaml:compose.tls.yaml:compose.policy.yaml`.

DSUI keeps DSM session identifiers in memory. Browsers get an opaque, HTTP-only, SameSite Strict cookie. Sessions expire after 30 minutes of inactivity. Active file transfers keep the session alive. Signing out ends the local session and requests a DSM logout.

If DSM requests a verification code, DSUI opens a separate sign-in step. The browser holds the password in memory until you sign in, go back or the five-minute challenge expires.

Interactive and WebAPI sign-ins share a limit of five failures per account and client IP, or eight per client IP, in five minutes. A normal verification prompt does not count as a failure. DSM sees the DSUI server as the source of sign-ins, so keep DSM Auto Block enabled and avoid exempting the server from it. If you use a proxy, configure the trusted proxy addresses in the account policy so separate clients have separate limits.

## Guest links

Set `DSUI_PUBLIC_SHARE_KEY` to a private, random value of at least 32 characters for links that survive a restart. Otherwise links use an ephemeral key. Optional `DSUI_PUBLIC_ORIGIN` selects a separate guest origin. Preserve that origin's Host header at the reverse proxy and keep the management origin private. Use a distinct guest hostname and restrict the proxy to the guest page, static assets and guest API routes `/api/publicShare`, `/api/publicShareTicket`, `/api/publicShareDownload` and `/api/publicShareDownload/<ticket>`. Changing the key invalidates DSUI links. Revoke the underlying share in DSM to disable its original URL too.

DSUI encrypts link metadata in a URL fragment. Anyone with the link can use the guest permissions granted by DSM. The download proxy uses the guest flow with no owner session. The browser receives a short-lived, single-use download ticket and streams the attachment to disk when DSM provides a compatible guest download path. Password prompts, upload requests and some folder downloads require access to the DSM guest portal.

## Account policy and API clients

The optional policy applies to traffic reaching DSUI. It does not change DSM login settings or restrict direct access to the NAS. To require traffic through DSUI, configure network access separately.

1. Copy [policy.example.json](../policy.example.json) to `policy.json`. Replace the example names and networks with your own. Use lowercase, normalized DSM account names, including any permitted aliases.
2. Set `COMPOSE_FILE=compose.yaml:compose.policy.yaml` in `.env`. For private TLS use `compose.yaml:compose.tls.yaml:compose.policy.yaml`. Recreate the container after changes.
3. Keep `defaultInteractive` false to deny unlisted accounts. Each listed account defaults to interactive access. Use `interactive: false` for API-only accounts, `api: true` with an explicit `from` list of IPs or CIDRs for service clients, or `blocked: true` to disable both. DSM still determines what each account can do.
4. When using a proxy, trust only the actual proxy addresses in `trustedProxies`. Make the proxy overwrite `X-Real-IP` with the client IP. Check the peer address seen from the container, particularly with Docker port forwarding.

The optional WebAPI gateway is off by default. For a compatible client, use the DSUI HTTPS host and port with the client's existing DSM credentials. It supports discovery, form-based POST login, IP-bound opaque sessions, GET and form requests to supported DSM-advertised CGI paths, and logout. Browser requests, arbitrary destinations, compound API calls and multipart uploads through this gateway are unsupported. The gateway can forward **writes** with the DSM account's privileges. An API-only login setting does not reduce those privileges.

## Publishing a release

Pushing a new Git tag triggers the [container workflow](../.github/workflows/container.yml). It runs the unit tests and production build, publishes the image to GHCR using the repository's `GITHUB_TOKEN`, then pulls and checks the UI and session endpoint on both AMD64 and ARM64. The image uses the Git tag, normalized for Docker. Stable tags like `v0.1.1` also update `latest`. Pin a version or digest for repeatable deployments.

Once both platforms pass, the workflow creates a [GitHub Release](https://github.com/ingoau/dsui/releases) with the pull command, linked commits since the previous reachable tag and a comparison link. With no earlier tag, it lists the full commit history. Tags outside the stable version format create prereleases.

The DSUI image supports anonymous pulls. If you publish from a fork, [configure package visibility](https://docs.github.com/en/packages/learn-github-packages/configuring-a-packages-access-control-and-visibility) separately from repository visibility.
