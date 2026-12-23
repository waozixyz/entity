# Changelog

## Unreleased

- Whoever signs up or signs in on a server of their own no longer has api.waozi.xyz in that account, and nothing is sent there; the Nodes page offers it.
- Firefox and Safari download the key file; before, it could not be saved there.
- A key that can't be saved from the profile page says so.
- An update from an older version keeps the chosen theme, color, text size and contrast.
- A key file that can't be read or saved says so, instead of "The server could not be reached".
- Enter confirms a PIN, a new password, a code and a key password, as it does at sign-in.
- Fixed: your own game levels, their changes and deletions reach your other devices.
- The fewest moves of every level reach all devices of an account, so stars stay after a new install.
- Dew can be bought with Bitcoin beside Monero, with exact amounts and codes; a minimum shows only where the server has one.
- Button labels stay as written instead of turning into capitals.
- "Key saved" in the PIN setup is only a toast.
- "Import key file" can choose a saved .key file on Android again.
- Input fields inside a game have an edge that stands out from the page, whatever border color the game uses.
- Names, tabs and headings in the accent color stay readable in dark themes.
- Dialog buttons stay at the bottom with equal widths; Reset theme is one of them. Import key file and Pair device are links in the sign-in text.
- A chosen theme, color or text size applies at once in apps that keep their own colors.
- A PIN entry is counted before it is checked, so quitting never gives an attempt back.
- Setting a device PIN first saves the key file, which five wrong PINs require.
- Let an idle app sleep: accounts check their files only after storage reports a change.
- Account, pairing, node, Dew and wallet statuses are toasts at the top right, without loading text.
- Create an account or sign in with a server password. A new device also needs the account's key file, and 2FA still applies.
- Add a device by scanning or pasting a pairing code and comparing six digits.
- Optional device PIN, kept by the Android Keystore or Linux Secret Service.
- Export the private key through the save picker and import every released key format.
- Signing out stops sync and ends the server session; the key stays on the device.
- Online backups can no longer be created or managed in the app. "Restore online backup" still opens an existing one with the account name and its password.
- Opening the account page shows a toast to save the key file, once per start, until this device has saved or imported it.
- An account without a server password offers "Set a password", which keeps its key. The page shows the result at once.
- The restore form says where to find the full account ID.
- Only the Entity app offers pairing. Apps that embed Entity show no pairing buttons and leave out its key exchange.
- Appearance and picture dialogs stay open in the standalone app.
- Optional Walt Pay checkout with exact BTC quotes and recovery after an interruption.
- Lumi chat and voice requests go through the connected account server.
- Shovey downloads Island from the node that issued its grant.
- Password managers can save the password after signing in.
