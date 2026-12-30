# Allin CLI

**Create a backend or frontend project from a ready-made template with one
command.**

Pick a framework, answer a few questions, and get a project with its
dependencies installed. TypeScript, Docker, a license, a `.env` file, and Git
are optional.

[![NPM Version](https://img.shields.io/npm/v/@faisalrmdhn08/allin-cli?style=flat-square)](https://www.npmjs.com/package/@faisalrmdhn08/allin-cli)
[![NPM Downloads](https://img.shields.io/npm/dm/@faisalrmdhn08/allin-cli?style=flat-square)](https://www.npmjs.com/package/@faisalrmdhn08/allin-cli)
[![Publish](https://img.shields.io/github/actions/workflow/status/Kolong-Meja/allin-cli/publish.yml?style=flat-square&label=publish)](https://github.com/Kolong-Meja/allin-cli/actions/workflows/publish.yml)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](https://opensource.org/license/mit)

## Table of Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Templates](#templates)
- [Options](#options)
- [Examples](#examples)
- [Good to Know](#good-to-know)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Roadmap](#roadmap)
- [License](#license)

## Requirements

| Tool               | Version     | Needed for                            |
| ------------------ | ----------- | ------------------------------------- |
| Node.js            | 22 or later | Running the CLI                       |
| npm                | 10 or later | Installing packages (default)         |
| pnpm, yarn, or bun | Any recent  | Optional, only when used with `--pm`  |
| Git                | Any recent  | Optional, only when used with `--git` |
| Docker             | Any recent  | Optional, to run the `--docker` files |

Check your versions:

```bash
node --version
npm --version
```

You also need an internet connection, because project dependencies are
downloaded from the npm registry.

## Installation

Run it without installing:

```bash
npx @faisalrmdhn08/allin-cli create
```

Or install it globally to use the `allin` command anywhere:

```bash
npm install -g @faisalrmdhn08/allin-cli
allin --version
```

<details>
<summary>Install with pnpm, yarn, or bun</summary>

```bash
pnpm add -g @faisalrmdhn08/allin-cli
yarn global add @faisalrmdhn08/allin-cli   # Yarn Classic (v1)
bun add -g @faisalrmdhn08/allin-cli
```

</details>

Update or uninstall:

```bash
npm install -g @faisalrmdhn08/allin-cli@latest
npm uninstall -g @faisalrmdhn08/allin-cli
```

## Quick Start

**1. Create a project** and answer the questions:

```bash
allin create
```

**2. Run it.** The command depends on the template:

| Template                                 | Commands                          |
| ---------------------------------------- | --------------------------------- |
| Express, Fastify, Koa, Node (JavaScript) | `npm start`                       |
| Express, Fastify, Koa, Node with `--ts`  | `npm run build`, then `npm start` |
| Feathers                                 | `npm run build`, then `npm start` |
| Other templates                          | See `scripts` in `package.json`   |

If you chose another package manager, use it in place of `npm`.

## Templates

Pass the value to `--template`:

| Backend    | Value     | Frontend  | Value     |
| ---------- | --------- | --------- | --------- |
| Express.js | `express` | Next.js   | `next`    |
| Fastify    | `fastify` | Vue.js    | `vue`     |
| FeathersJS | `feather` | Svelte    | `svelte`  |
| NestJS     | `nest`    | Astro     | `astro`   |
| Koa        | `koa`     | SolidJS   | `solid`   |
| Node.js    | `node`    | VanillaJS | `vanilla` |

Express, Fastify, Koa, Node.js, and VanillaJS use JavaScript by default. Add
`--ts` to use TypeScript. The other templates already use TypeScript.

## Options

```bash
allin create [name] [directory] [type] [options]
```

- `name`: project name
- `directory`: an **existing** folder; the project is created in a new folder
  inside it
- `type`: `backend` or `frontend`; not needed with `--template`

| Option                         | Description                                                | Default |
| ------------------------------ | ---------------------------------------------------------- | ------- |
| `-n, --name <name>`            | Project name                                               | Asked   |
| `-d, --dir <dir>`              | Existing folder to create the project in                   | Asked   |
| `--template <template>`        | Template to use, see [Templates](#templates)               | Asked   |
| `--pm, --package-manager <pm>` | `npm`, `pnpm`, `yarn`, or `bun`                            | `npm`   |
| `--ts, --typescript`           | Set up TypeScript                                          | Off     |
| `--dk, --docker`               | Add a Dockerfile and `compose.yml`                         | Off     |
| `--env`                        | Add a starter `.env` file                                  | Off     |
| `--readme`                     | Add a starter README                                       | Off     |
| `--git`                        | Create a Git repository and first commit, after asking you | Off     |
| `--li, --license <license>`    | License to add, see the values below                       | Asked   |
| `--au, --author <author>`      | Author in `package.json`                                   | -       |
| `--desc, --description <desc>` | Description in `package.json`                              | -       |
| `--ver, --version <version>`   | Project version in `package.json`                          | -       |
| `-f, --force`                  | Allow replacing an existing project folder                 | Off     |
| `-h, --help`                   | Show help                                                  | -       |

**License values:** `mit`, `apache-2`, `bsd-2`, `bsd-3`, `gpl-3`, `lgpl-3`,
`isc`, `unlicense`

`allin --version` shows the version of the CLI. `allin create --version 2.0.0`
sets the version of your new project.

## Examples

Create an Express API in the current folder:

```bash
allin create my-api . --template express --license mit
```

Create a TypeScript API with Docker, `.env`, and Git:

```bash
allin create my-api . \
  --template express \
  --license mit \
  --author "Your Name" \
  --ts --docker --env --git
```

Create a Fastify API with pnpm:

```bash
allin create my-api . --template fastify --license mit --pm pnpm
```

Flags reduce the number of questions, but some are always asked, such as which
dependencies to include. The CLI therefore needs an interactive terminal and is
not ready for unattended use in CI.

## Good to Know

- **Existing folders are protected.** The CLI refuses to replace a folder unless
  you use `--force`. With `--force`, the old folder is backed up and restored if
  creation fails. The backup is **deleted after a successful run**.
- **The name can set the project type.** A name containing the separate word
  `backend` or `frontend`, such as `shop-backend`, selects that type, even over
  `--template`. Framework names are not detected.
- **Recent projects can be reused.** Generated projects are cached for 7 days.
  Reusing one copies it as is, so options such as `--ts` or `--author` are not
  applied.
- **Docker files are a starting point.** Replace the placeholder names and paths
  before using them. The Dockerfile is named after your package manager, for
  example `npm.Dockerfile`.
- **Update notices.** The CLI checks npm for a new version at most once a day.
- **Exit codes.** A failed run exits with code `1`.

## Troubleshooting

| Problem                             | Solution                                                                                                   |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `Package manager not available`     | Install the package manager, or use `--pm npm`                                                             |
| `Path not found`                    | Create the target directory first                                                                          |
| `Unable to overwrite`               | Choose another name, or use `--force` to replace the folder                                                |
| `ERR_PNPM_IGNORED_BUILDS`           | On macOS or Linux, put `pnpm_config_strict_dep_builds=false` before the `allin` command, or use `--pm npm` |
| Git is initialized without a commit | Set `git config --global user.name` and `user.email`, then commit manually                                 |

Still stuck? [Open an issue](https://github.com/Kolong-Meja/allin-cli/issues)
with the command you ran and the full error message.

## Contributing

Bug reports, ideas, and pull requests are welcome. Please read the
[Code of Conduct](CODE_OF_CONDUCT.md) first.

### 1. Set up the project

You need Node.js 22+, npm 10+, and Git. Fork the repository on GitHub, then:

```bash
git clone https://github.com/<your-username>/allin-cli.git
cd allin-cli
git remote add upstream https://github.com/Kolong-Meja/allin-cli.git
git fetch upstream
git switch -c feat/my-change upstream/dev
npm install
```

`dev` is the development branch and `main` is the release branch.

### 2. Run your local version

```bash
npm run build
node dist/index.js create
```

Run `npm run build` again after each change. To skip the build step, use
`npm start -- create`, which runs the source through `tsx`. npx may ask to
download `tsx` the first time.

On `dev`, the package is private and named `allin` with version `0.0.0`, so the
update check is turned off there.

### 3. Know the code

| Path                              | Contents                                         |
| --------------------------------- | ------------------------------------------------ |
| `src/index.ts`                    | Entry point                                      |
| `src/core/program.ts`             | Commands and options                             |
| `src/core/commands/create.ts`     | Main flow of `allin create`                      |
| `src/core/generators/`            | Project generation                               |
| `src/constants/`                  | Lists of frameworks, dependencies, and licenses  |
| `src/utils/`                      | Helpers such as rollback and the update notifier |
| `src/__tests__/`                  | Tests                                            |
| `templates/backend/`, `frontend/` | Project templates                                |
| `templates/addons/`               | Docker, config, README, and TypeScript add-ons   |

**To add a template:** put it in `templates/backend/<name>-project` or
`templates/frontend/<name>-project`, then register it in
`src/constants/global.ts` and add its dependencies in `src/constants/`.

### 4. Check and submit

```bash
npm run build
npm test
npx prettier --check <files-you-changed>
```

Also create a project with your local build to confirm that it works. Then push
your branch and open a pull request to `dev`, explaining what changed and why.
Keep each pull request to one fix or feature.

### Keep your clone up to date

```bash
git fetch upstream
git rebase upstream/dev
npm install
npm run build
```

### Releasing (maintainers)

1. Merge `dev` into `main`, keeping the package name `@faisalrmdhn08/allin-cli`
   on `main`.
2. On `main`, set the new version in `package.json` and `package-lock.json`,
   then commit and push.
3. Push a matching tag, for example `v1.0.32`. GitHub Actions then publishes to
   npm. The publish fails if the tag and the version differ.

## Roadmap

- [x] Update notifier
- [ ] `--yes` to skip every question
- [ ] `--dry-run` to preview without writing files
- [ ] `allin doctor` to check your environment
- [ ] `.allinrc` for default options
- [ ] Framework detection from the project name
- [ ] Custom templates from remote repositories
- [ ] Backend and frontend in a single run

## License

[MIT](LICENSE), created by [Faisal Ramadhan](https://github.com/Kolong-Meja).
Contact: [faisalramadhan1299@gmail.com](mailto:faisalramadhan1299@gmail.com)
