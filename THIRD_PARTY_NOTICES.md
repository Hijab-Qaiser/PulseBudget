# Third-party notices

PulseBudget itself is released under the MIT License (see [LICENSE](LICENSE)). It depends on the open-source
packages below. They are installed from their public registries by `pip` and `npm` and are **not** vendored or
redistributed in this repository. Licences are taken from the installed package metadata of the tested versions
(`backend/requirements-lock.txt`, `frontend/package-lock.json`).

## Backend (Python)

| Package | Tested version | Licence |
|---|---|---|
| fastapi | 0.168.0 | MIT |
| uvicorn | 0.56.0 | BSD-3-Clause |
| pydantic | 2.14.4 | MIT |
| pydantic-settings | 2.16.4 | MIT |
| asyncssh | 2.24.2 | EPL-2.0 OR GPL-2.0-or-later (dual licence; used unmodified as a dependency under EPL-2.0) |
| Jinja2 | 3.1.6 | BSD-3-Clause |
| pytest (test only) | 9.0.3 | MIT |
| httpx (test only) | 0.29.0 | BSD-3-Clause |

Transitive packages are MIT, BSD, Apache-2.0, ISC, PSF-2.0 or MPL-2.0 (certifi).

## Frontend (npm)

| Package | Tested version | Licence |
|---|---|---|
| react, react-dom | 19.3.1 | MIT |
| react-router-dom | 7.18.7 | MIT |
| recharts | 3.11.3 | MIT |
| framer-motion | 15.0.2 | MIT |
| lucide-react (icons) | 1.91.0 | ISC |
| @fontsource-variable/inter, /plus-jakarta-sans, /jetbrains-mono (fonts) | 5.3.x | SIL Open Font License 1.1 |

The build and test tools are dev-only and are not part of the built UI: Vite, Vitest, Testing Library, ESLint,
Tailwind CSS, jsdom and typescript-eslint are MIT, and TypeScript is Apache-2.0. Some build-time transitive packages
use MPL-2.0 (lightningcss) or CC-BY-4.0 (caniuse-lite data). No GPL, AGPL or LGPL package is in the frontend
dependency tree.

The fonts are bundled into `frontend/dist` when the UI is built. If you distribute a built UI, include the OFL-1.1
licence text that ships with each `@fontsource-variable` package.

## QNX Software Development Platform

The native engine is built with the QNX SDP 8.0, which is proprietary and licensed separately by BlackBerry QNX.
No SDP headers, libraries, tools, licence files or VM images are in this repository, and `.gitignore` excludes
them. Built engine binaries statically link the SDP's C++ runtime by default, so do not redistribute them; build
from source with your own SDP licence. QNX is a trademark of BlackBerry Limited; PulseBudget is not affiliated with
or endorsed by BlackBerry.
