# LocalPass

> [!WARNING]
> This extension was built entirely using AI. I only use it to store testing accounts. Do not use LocalPass to store real passwords, personal accounts, production credentials, or any other sensitive information. It has not received an independent security audit.

LocalPass is a small, local-only Chrome password manager intended for development and testing accounts.

LocalPass is available under the [MIT License](LICENSE).

## Features

- Master-password protected encrypted vault
- URI, email/username, password, label, and notes
- Site-aware credential suggestions and autofill
- Explicit save and password-update prompts after form submission
- Cryptographically random password generator
- Encrypted JSON backup export and restore
- Search, edit, copy, and delete credential management
- No account, server, analytics, or network requests

## Install in Chrome

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project directory.
5. Pin LocalPass from the extensions menu.

The first time you open LocalPass, create a master password of at least eight characters. The master password cannot be recovered.

## Security model

Vault entries are encrypted before being stored in `chrome.storage.local` using AES-256-GCM. The encryption key is derived from the master password with PBKDF2-SHA-256 (310,000 iterations and a random salt). While unlocked, the derived key is kept in Chrome's extension-only session storage and is removed when you lock the vault or end the browser session.

Exports contain the already-encrypted vault. Restoring an export requires the master password that was active when that export was created.

This extension is designed for test credentials. It has not received an independent security audit and should not be treated as a replacement for a production password manager.

## Development

There is no build step and no external dependency. After editing files, click the reload button for LocalPass on `chrome://extensions` and refresh any open test page.
