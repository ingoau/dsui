# DSUI

A responsive web console for Synology NAS devices. Browse files, check drives and backups, manage users, and inspect containers with your existing DSM account. Use **⌘ K** or **Ctrl K** to jump to an app, folder, or setting.

![DSUI overview with demo data](docs/screenshots/dark.png)

## Try the demo

```sh
git clone https://github.com/ingoau/dsui.git
cd dsui
docker compose up --build -d
docker compose port dsui 8080
```

Open the printed address on the Docker host. Without `DSM_URL`, DSUI uses sample data.

The [container image](https://github.com/ingoau/dsui/pkgs/container/dsui) supports Linux on AMD64 and ARM64. See [setup and configuration](docs/setup.md) to run the image, connect a NAS, or configure HTTPS and access policies.

[Features and shortcuts](docs/guide.md) · [DSM compatibility](docs/guide.md#coverage) · [Mobile view](docs/screenshots/mobile.png)
