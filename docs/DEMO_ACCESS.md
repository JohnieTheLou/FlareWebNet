# FlareWebNet demo access

## Start the demo

1. Install the **Live Server** extension for Visual Studio Code.
2. Open the repository root in Visual Studio Code.
3. Choose **Go Live**. The repository settings use port `5050` and listen on the local network.

## Addresses

- FlareWebNet on the host computer: `http://localhost:5050/`
- Administration on the host computer: `http://localhost:5050/admin/`
- FlareWebNet from the same LAN: `http://<HOST_IPV4>:5050/`
- Administration from the same LAN: `http://<HOST_IPV4>:5050/admin/`

Find `<HOST_IPV4>` with `ipconfig` on Windows and use the IPv4 address of the active Wi-Fi or Ethernet adapter. Allow Live Server through Windows Firewall for **Private networks** when prompted.

## Demo administrator

- Email: `admin@flarewebnet.demo`
- Password: `johnie123J`

## Demo limitations

This implementation intentionally uses browser storage. User accounts, sessions, diagrams, and CRM changes are not shared between devices or browsers. Client-side authentication is suitable for demonstration only and must not be treated as a production security boundary.

Live Server must remain running for LAN access. For permanent access, deploy the static site to an always-on host. A real multi-user release should connect both `/` and `/admin/` to a shared authentication and database service.

