# Security

## Report a problem

Use the repository's **Security** tab and choose **Report a vulnerability**. Please do not open a public issue. Include the version, your system and the steps. This is a volunteer project and there is no guaranteed response time.

The newest release gets fixes. Older ones do not.

## What Bezelcraft protects against

| Risk | What happens |
|---|---|
| A recipe or argument points outside the project | Refused, including through symbolic links. Only the project folder is read or written |
| A file is replaced by accident | Existing files are kept unless you pass `--overwrite` |
| Huge or malformed pictures, models and recipes | Size, pixel and triangle limits are checked before decoding |
| A damaged or mixed-up scene or 3D model | Its SHA-256 is compared with the recorded one before use |
| Unexpected network use | Rendering makes no connections. There is no telemetry |
| A captured page reaches other systems | Capture accepts `http` and `https` on this computer only. Other sites need `--allow-origin`. It uses an empty browser profile with none of your cookies |
| An agent is tricked into opening an address | The MCP server has no tool that opens addresses |

## What it does not protect against

- A page you choose to capture runs its own scripts, as in any browser.
- Pictures are decoded by libvips through sharp. Keep it up to date.
- Checksums catch damage and wrong downloads. They do not stop someone who can already edit the installed package.
- Bezelcraft cannot tell whether a screenshot contains private data. Look before you publish.
