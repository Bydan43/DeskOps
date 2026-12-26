# Reporting a security issue

Please report suspected vulnerabilities privately. This includes exposure of session data, unexpected access to the local service, plugin permission issues and problems with release artifacts.

1. In the DeskOps repository on GitHub, open **Security → Advisories → Report a vulnerability**.
2. Provide the affected DeskOps version or commit, operating system, and Desktop or browser version. Describe the impact and the shortest steps to reproduce it using synthetic data.
3. If the private reporting button is unavailable, open a public issue asking the maintainers to enable private reporting. Include **only that request**. Keep the details private until a secure channel is available.

Do not post a public reproduction, pull request or log for a suspected vulnerability. Even in a private report, omit tokens, passwords, `.env` files, session identifiers, real project paths and conversation contents.

If a credential was exposed, revoke or rotate it with its issuer. Reporting the incident here does not invalidate the credential.
