# Folio

A Markdown-friendly notes app with nested pages, editable dates and a shared workspace you can host yourself. Write offline on your device or connect to a server to use the same notes across devices.

[Download Folio](https://github.com/ptfpinho23/Folio/releases/latest)

| Platform | Download |
| --- | --- |
| Windows x64 | Setup executable |
| macOS | Apple silicon (arm64) or Intel (x64) disk image |
| Android 8+ | Signed APK, requires a current Android System WebView |
| Browser | Open the standalone Folio.html file |

Windows builds are unsigned. The macOS apps use ad hoc signing and are not notarized. The Android signing certificate fingerprint is in `android/signer.sha256`. Releases include SHA-256 checksums.

## Writing

- Select **New page**, type a title and press Enter to write.
- Type **@tomorrow** or **@next Wednesday**. A short pause, space or punctuation turns the phrase into an editable date. Click the date to change it or add an end date. Undo restores the original text.
- Try **@today**, **@yesterday**, **@last Friday**, **@in 2 weeks**, **@next month**, **@2028-02-29**, **@amanhã** or **@próxima quarta-feira**. Dates use the device’s local calendar. Next Wednesday is the first Wednesday strictly after today. This week runs from Monday to Sunday.
- Type `/` to choose a command. Use `/page` for a child page, `/divider` for a horizontal line and `/date` for the date picker.
- Start a line with `#`, `##`, `###`, `-`, `1.`, `[]` or `>` followed by a space. Try `**bold**` and `*italic*` or paste Markdown.
- Select a word or phrase to format it. The underlined A changes the text or highlight color.
- Search with Ctrl+K or Cmd+K. Matching titles appear first, with parent pages and highlighted excerpts for body matches. Search handles accents, reordered words and minor title typos. MCP uses the same ranking.
- Open **Settings → Appearance** to follow the device theme or choose light or dark.

## Storage and sync

The app starts with local notes. Each installation and browser profile has separate storage. Use **Settings → Download backup** before clearing app data or moving to a new device. Restoring a JSON backup replaces the current workspace. **Page options → Export Markdown** exports just the current page.

In the app, open **Settings → Shared workspace** and enter your Folio server’s HTTPS address. Sign in with the server access key. Local notes stay on your device. You can also open the HTTPS address in a browser and install Folio as a PWA. The service worker caches public UI assets only. Shared notes require a connection. Wait for **Saved to server** before switching devices. If edits conflict, download your pending changes before reloading.

### Android startup

After you sign in successfully, Android opens that server on the next launch. Select **Keep me signed in on this device** to store the access key encrypted with Android Keystore. If you leave this unchecked, startup opens the sign-in form for your server. To remove the saved key while keeping the address, use **Settings → Lock workspace**.

Use Android Back to return to the offline editor. Under **Settings → Shared workspace**, choose **Forget server** to clear the saved connection and start locally again. Failed connection attempts leave the working address intact. If a server is offline on launch, choose **Retry** or **Local notes**. Sign in once after upgrading from 1.0.0. The server needs the updated Folio web interface to support remembered sign-in.

## Host a workspace

Use Node.js 24 and npm. From the repository root run the following commands.

```sh
npm ci
npm run build
FOLIO_HOST=127.0.0.1 npm run lan
```

Open http://127.0.0.1:3000 and use the key generated in `.folio/access-key.txt`. The workspace lives in `.folio/notes.sqlite`. Keep both files private. The server defaults to port 3000 and accepts private network addresses. Set `FOLIO_HOSTNAME` to allow a specific LAN hostname.

For Docker Compose, create a private `.folio` directory writable by UID 1000 and a local `.env` file with `FOLIO_LAN_IP`, `FOLIO_HOSTNAME` and `FOLIO_HTTPS_ORIGIN`. Build Folio.html first, then run `docker compose up --build -d --wait`. Terminate HTTPS at a trusted reverse proxy and forward to loopback port 3000 while preserving Host. Use the same HTTPS origin including any custom port. Keep plain HTTP on a trusted network.

Change the key in **Settings → Access token → Change**. Choose **Generate** or enter a 24–256 character token, copy it somewhere safe and select **Save token**. Other tabs, devices and HTTP clients will need the new token. Anyone with the key can read, write and change access to this workspace.

### Dictation

In the secure workspace, position the cursor or select text. Tap the microphone, allow recording, then choose **Stop** and review the transcript before inserting it. Recording stops after two minutes or when the app is hidden. Cancel while recording to discard audio before upload. Audio is processed in memory on your Folio server. The Docker image includes whisper.cpp and the multilingual base model. Without Docker, set `WHISPER_CLI` and `WHISPER_MODEL` to the executable and model paths.

### MCP

Open **Settings → MCP connection** for the URL, token and connection test. Streamable HTTP clients use `/mcp` at the workspace origin and an `Authorization` header with `Bearer <key>`. Keep the key out of URLs. Run `npm run mcp` for stdio access on the server against the same data directory. Stdio relies on local filesystem permissions.

Available tools are `list_pages`, `search_pages`, `read_page`, `create_page`, `append_page` and `update_page`. Read the current page version before editing. Appending preserves formatting. Replacing a page with Markdown can remove rich formatting.

## Development

- Run `npm run dev` for the editor or `npm start` for the built offline file on loopback port 4173.
- Run `npm run build`, `npx playwright install chromium`, `npm test` and `npm run test:network`. For the microphone test, set the two Whisper paths and set `FOLIO_TEST_AUDIO` to the absolute path of whisper.cpp’s samples/jfk.wav.
- For desktop, run `npm ci --prefix desktop` then `npm start --prefix desktop`. Build on Windows with `npm run package --prefix desktop -- --win --x64` or on macOS with `npm run package --prefix desktop -- --mac --arm64` (or `--x64`).
- For Android, use Java 21, Gradle 8.14.3, API 36 and build tools 35 and 36. Run `gradle -p android :app:assembleDebug` to build an installable development package.

### Publishing

Main branch builds and pull requests run browser tests and build all targets. Publishing uses a separately signed Android release so the private signing key stays off CI.

1. Update package versions and the Android version code. Commit the source and build from a clean checkout without local server overrides.
2. Run `npm ci && npm run build` and `gradle -p android :app:assembleRelease`.
3. With the signing directory configured via `FOLIO_SIGNING_DIR` (PKCS12 file folio.p12, alias folio, password file named password), run `scripts/stage-android.sh`. This stages the signed package and source revision on the android-builds branch.
4. Push a version tag such as `v1.0.0` for that same commit. The release workflow checks the signing certificate, revision and bundled editor before publishing the downloads.
