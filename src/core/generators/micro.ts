import {
  BASE_PATH,
  CACHE_BASE_PATH,
  CACHE_TTL_MS,
  INSTALL_TIMEOUT_MS,
  PM_CHECK_TIMEOUT_MS,
} from '@/config.js';
import { TYPESCRIPT_DEFAULT_DEPENDENCIES } from '@/constants/default.js';
import {
  BACKEND_FRAMEWORKS,
  FRONTEND_FRAMEWORKS,
  LICENSES,
} from '@/constants/global.js';
import {
  PackageManagerNotAvailableError,
  UnidentifiedTemplateError,
} from '@/exceptions/error.js';
import { __pathNotFound } from '@/exceptions/trigger.js';
import type {
  CachedEntry,
  MicroGeneratorBuilder,
} from '@/interfaces/global.js';
import type {
  __AddDockerBakeParams,
  __AddDockerParams,
  __AddEnvParams,
  __AddLicenseParams,
  __AddReadmeParams,
  __InstallDependenciesParams,
  __InstallTypescriptParams,
  __SetupDockerParams,
  __SetupInstallationParams,
  __SetupOthersParams,
  __SetupProjectParams,
  __SwitchPackageManagerParams,
  __UpdateDependenciesParams,
  __UpdatePackageMetadataParams,
  __UseTypescriptParams,
  Mixed,
} from '@/types/global.js';
import {
  hasValue,
  isBackend,
  isEmptyString,
  isUndefined,
} from '@/utils/guard.js';
import { errorBox, warnBox } from '@/utils/info-box.js';
import { __backupIfExists } from '@/utils/rollback.js';
import chalk from 'chalk';
import { execa, type Options } from 'execa';
import fse from 'fs-extra';
import inquirer from 'inquirer';
import type { Ora } from 'ora';
import path from 'path';

export class MicroGenerator implements MicroGeneratorBuilder {
  static #instance?: MicroGenerator;

  #templateCache = new Map<string, string[]>();

  private constructor() {}

  public static get instance(): MicroGenerator {
    if (!MicroGenerator.#instance) {
      MicroGenerator.#instance ??= new MicroGenerator();
    }

    return MicroGenerator.#instance;
  }

  public async setupProject(params: __SetupProjectParams) {
    await this.__checkCacheReady(CACHE_BASE_PATH, CACHE_TTL_MS);

    const isPathExist = fse.existsSync(params.desPath);

    if (params.optionValues.force && isPathExist) {
      const forceOverwriteProjectConfirmation = await inquirer.prompt({
        name: 'forceOverwrite',
        type: 'confirm',
        message: `Are you sure to overwrite ${params.desPath} project?`,
        default: false,
        when: () => isPathExist,
      });

      if (forceOverwriteProjectConfirmation.forceOverwrite) {
        await __backupIfExists(params.desPath);
      } else {
        process.exit(0);
      }
    }

    const tempDir = path.join(
      BASE_PATH,
      'templates',
      'temp',
      params.projectName,
    );
    await fse.ensureDir(tempDir);
    await fse.copy(params.sourcePath, tempDir);

    return async () => {
      await fse.copy(tempDir, params.desPath);
      await fse.remove(tempDir);

      try {
        await this.__storeCachedProject(
          CACHE_BASE_PATH,
          CACHE_TTL_MS,
          params.projectType,
          params.desPath,
          params.projectName,
        );
      } catch (error: Mixed) {
        errorBox(error);
      }
    };
  }

  public async setupDocker(params: __SetupDockerParams) {
    if (!params.isAddingDocker) return;

    if (!params.isAddingBake)
      await this.__addDocker({
        spinner: params.spinner,
        desPath: params.desPath,
        selectedPackageManager: params.selectedPackageManager,
      });
    else
      await this.__addDockerBake({
        spinner: params.spinner,
        desPath: params.desPath,
        selectedPackageManager: params.selectedPackageManager,
      });
  }

  public async setupOthers(params: __SetupOthersParams) {
    if (
      params.optionValues.packageManager &&
      !isEmptyString(params.optionValues.packageManager)
    ) {
      await this.__switchPackageManager({
        spinner: params.spinner,
        selectedPackageManager: params.optionValues.packageManager,
        projectName: params.projectName,
        desPath: params.desPath,
      });
    }

    if (params.optionValues.typescript) {
      await this.__useTypescript({
        spinner: params.spinner,
        projectType: params.projectType,
        projectName: params.projectName,
        selectedframework: params.selectedFramework,
        selectedPackageManager: params.optionValues.packageManager,
        desPath: params.desPath,
      });
    }

    if (
      hasValue(params.optionValues.author) ||
      hasValue(params.optionValues.description) ||
      hasValue(params.optionValues.version)
    ) {
      await this.__updatePackageMetadata({
        spinner: params.spinner,
        optionValues: params.optionValues,
        projectName: params.projectName,
        desPath: params.desPath,
      });
    }

    await this.__addLicense({
      spinner: params.spinner,
      optionValues: params.optionValues,
      projectName: params.projectName,
      desPath: params.desPath,
    });

    if (params.optionValues.readme) {
      await this.__addReadme({
        spinner: params.spinner,
        optionValues: params.optionValues,
        projectName: params.projectName,
        projectType: params.projectType,
        desPath: params.desPath,
      });
    }

    if (params.optionValues.env) {
      await this.__addEnv({
        spinner: params.spinner,
        optionValues: params.optionValues,
        projectName: params.projectName,
        projectType: params.projectType,
        desPath: params.desPath,
      });
    }

    // Must stay last so the first commit contains every generated file.
    if (params.optionValues.git) {
      await this.__addGit(params.spinner, params.desPath);
    }
  }

  public async setupInstallation(params: __SetupInstallationParams) {
    if (params.selectedDependencies.length < 1) {
      return;
    }

    await this.__installDependencies({
      spinner: params.spinner,
      selectedDependencies: params.selectedDependencies,
      selectedPackageManager: params.selectedPackageManager,
      desPath: params.desPath,
    });

    await this.__updateDependencies({
      spinner: params.spinner,
      selectedPackageManager: params.selectedPackageManager,
      projectName: params.projectName,
      desPath: params.desPath,
    });
  }

  // --------------------------------------------------------------------------
  // CACHE / LISTING
  // --------------------------------------------------------------------------
  public async __getListCachedProjects(
    cacheBasePath: string,
    projectType: string,
  ): Promise<CachedEntry[]> {
    const isPathExist = await fse.pathExists(cacheBasePath);

    if (!isPathExist) {
      await fse.ensureDir(cacheBasePath);
    }

    if (!projectType) return [];

    const typeDir = path.join(cacheBasePath, projectType);
    await fse.ensureDir(typeDir);

    const names = await fse.readdir(typeDir);
    const result = await Promise.all(
      names.map(async (name) => {
        if (!name) return null;

        const projectPath = path.join(typeDir, name);

        try {
          const stat = await fse.stat(projectPath);

          return {
            name: name,
            path: projectPath,
            createdMs: stat.birthtimeMs,
          } as CachedEntry;
        } catch (error: Mixed) {
          errorBox(error);
        }
      }),
    );

    return result.filter((x): x is CachedEntry => x !== null);
  }

  public async __loadCachedProject(
    cacheBasePath: string,
    cacheName: string,
    projectType: string,
    desPath: string,
  ): Promise<void> {
    const entryPath = path.join(cacheBasePath, projectType, cacheName);

    await fse.ensureDir(entryPath);

    await fse.copy(entryPath, desPath);
  }

  // --------------------------------------------------------------------------
  // DOCKER / BAKE
  // --------------------------------------------------------------------------
  private async __addDocker(params: __AddDockerParams) {
    const dockerComposePaths = this.__getDockerPaths(
      'compose.yml',
      params.desPath,
    );

    await this.__copyWithSpinner(
      params.spinner,
      'docker compose file',
      dockerComposePaths.sourcePath,
      dockerComposePaths.desPath,
    );

    const dockerFileBasedOnPm =
      params.selectedPackageManager === 'npm'
        ? 'npm.Dockerfile'
        : params.selectedPackageManager === 'pnpm'
          ? 'pnpm.Dockerfile'
          : params.selectedPackageManager === 'yarn'
            ? 'yarn.Dockerfile'
            : 'bun.Dockerfile';

    const dockerFilePaths = this.__getDockerPaths(
      dockerFileBasedOnPm,
      params.desPath,
    );

    await this.__copyWithSpinner(
      params.spinner,
      'dockerfile',
      dockerFilePaths.sourcePath,
      dockerFilePaths.desPath,
    );
  }

  private async __addDockerBake(params: __AddDockerBakeParams) {
    const composePaths = this.__getDockerPaths('compose.yml', params.desPath);

    await this.__copyWithSpinner(
      params.spinner,
      'docker compose file',
      composePaths.sourcePath,
      composePaths.desPath,
    );

    const dockerFileBasedOnPm =
      params.selectedPackageManager === 'npm'
        ? 'npm.Dockerfile'
        : params.selectedPackageManager === 'pnpm'
          ? 'pnpm.Dockerfile'
          : params.selectedPackageManager === 'yarn'
            ? 'yarn.Dockerfile'
            : 'bun.Dockerfile';

    const dockerFilePaths = this.__getDockerPaths(
      dockerFileBasedOnPm,
      params.desPath,
    );

    await this.__copyWithSpinner(
      params.spinner,
      'dockerfile',
      dockerFilePaths.sourcePath,
      dockerFilePaths.desPath,
    );

    const dockerBakePaths = this.__getDockerPaths(
      'docker-bake.hcl',
      params.desPath,
    );

    await this.__copyWithSpinner(
      params.spinner,
      'docker bake file',
      dockerBakePaths.sourcePath,
      dockerBakePaths.desPath,
    );
  }

  // --------------------------------------------------------------------------
  // GIT / LICENSE / README / ENV
  // --------------------------------------------------------------------------
  private async __addGit(spinner: Ora, desPath: string) {
    const initializeGitQuestion = await inquirer.prompt({
      name: 'addGit',
      type: 'confirm',
      message: `Do you want us to run git init?`,
      default: false,
    });

    if (!initializeGitQuestion.addGit) {
      warnBox(
        'Warning Information',
        `You can run ${chalk.bold('git init')} later.`,
      );
      return;
    }

    spinner.start(`Initializing Git repository, please wait for a moment.`);

    await execa('git', ['init'], {
      cwd: desPath,
    });

    // Keep dependencies and secrets out of the first commit.
    const gitignorePath = path.join(desPath, '.gitignore');
    if (!(await fse.pathExists(gitignorePath))) {
      await fse.writeFile(
        gitignorePath,
        [
          'node_modules/',
          'dist/',
          'build/',
          'coverage/',
          '.next/',
          '.astro/',
          '.svelte-kit/',
          '.env',
          '.env.*',
          '!.env.example',
          '*.log',
          '',
        ].join('\n'),
      );
    }

    try {
      await execa('git', ['add', '--all'], { cwd: desPath });
      await execa('git', ['commit', '-m', 'Initial commit'], { cwd: desPath });
    } catch (error: Mixed) {
      // e.g. missing git identity; not worth discarding the whole project.
      spinner.warn('Git repository initialized, but the first commit failed.');
      warnBox('Warning Information', error.stderr || error.message);
      return;
    }

    spinner.succeed(`Git repository initialized with the first commit.`);
  }

  private async __addLicense(params: __AddLicenseParams) {
    const licenseSelection = await inquirer.prompt({
      name: 'license',
      type: 'list',
      message: 'Which license do you want to use:',
      choices: LICENSES.licenses
        .sort((i, e) =>
          i.name.toLowerCase().localeCompare(e.name.toLowerCase(), 'en-US'),
        )
        .map((l) => l.actualName),
      default: 'MIT License',
      loop: false,
      when: () => isUndefined(params.optionValues.license),
    });

    const licenseFile = isUndefined(params.optionValues.license)
      ? LICENSES.licenses.find((l) => l.actualName === licenseSelection.license)
      : LICENSES.licenses.find((l) => l.name === params.optionValues.license);

    if (!licenseFile) {
      throw new UnidentifiedTemplateError(
        `${chalk.bold('Unidentified template')}: ${chalk.bold(licenseSelection.license)} file template is not defined.`,
      );
    }

    params.spinner.start(
      `Start adding ${chalk.bold(
        licenseFile.actualName,
      )} file into ${chalk.bold(params.projectName)}.`,
    );

    const licenseSrcPath = path.join(BASE_PATH, licenseFile.path);

    await fse.copy(licenseSrcPath, params.desPath);

    params.spinner.succeed(
      `Adding ${chalk.bold(
        licenseFile.actualName,
      )} file on ${chalk.bold(params.projectName)} succeed.`,
    );
  }

  private async __addReadme(params: __AddReadmeParams) {
    const backendReadme = this.__getReadmePaths(
      'BACKEND_README.md',
      params.desPath,
    );
    const frontendReadme = this.__getReadmePaths(
      'FRONTEND_README.md',
      params.desPath,
    );

    const readmeSourcePath =
      params.projectType !== 'backend'
        ? frontendReadme.sourcePath
        : backendReadme.sourcePath;

    const readmeTargetPath = path.join(params.desPath, 'README.md');

    await this.__copyWithSpinner(
      params.spinner,
      'readme',
      readmeSourcePath,
      readmeTargetPath,
    );
  }

  private async __addEnv(params: __AddEnvParams) {
    const backendEnvPaths = this.__getEnvPaths('.env.backend', params.desPath);
    const frontendEnvPaths = this.__getEnvPaths(
      '.env.frontend',
      params.desPath,
    );

    const envSourcePath =
      params.projectType !== 'backend'
        ? frontendEnvPaths.sourcePath
        : backendEnvPaths.sourcePath;

    const envTargetPath = path.join(params.desPath, '.env');

    await this.__copyWithSpinner(
      params.spinner,
      '.env',
      envSourcePath,
      envTargetPath,
    );
  }

  // --------------------------------------------------------------------------
  // PACKAGE MANAGER / TYPESCRIPT
  // --------------------------------------------------------------------------
  public async __ensurePackageManagerAvailable(
    packageManager: string,
  ): Promise<void> {
    try {
      await execa(packageManager, ['--version'], {
        stdio: 'ignore',
        timeout: PM_CHECK_TIMEOUT_MS,
      });
    } catch (error: Mixed) {
      throw new PackageManagerNotAvailableError(
        `${chalk.bold('Package manager not available')}: ${chalk.bold(
          packageManager,
        )} could not be executed on your system.\n\n${chalk.bold(
          'Tips',
        )}:\n- Make sure ${chalk.bold(
          packageManager,
        )} is installed globally and available on your PATH.\n- If you're using Corepack, try running ${chalk.bold(
          'corepack enable',
        )} first.\n- Restart your terminal if you just installed it.`,
      );
    }
  }

  private async __switchPackageManager(params: __SwitchPackageManagerParams) {
    const __lockFiles = [
      'package-lock.json',
      'yarn.lock',
      'pnpm-lock.yaml',
      'bun.lock',
    ];

    for (const file of __lockFiles) {
      const lockFilePath = path.join(params.desPath, file);

      if (await fse.exists(lockFilePath)) {
        await fse.remove(lockFilePath);
      }
    }

    const nodeModulePath = path.join(params.desPath, 'node_modules');

    if (await fse.exists(nodeModulePath)) {
      await fse.remove(nodeModulePath);
    }

    const executeChangingPmCommand = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      true,
    );

    await this.executePackageManager(executeChangingPmCommand, ['install'], {
      cwd: params.desPath,
      timeout: INSTALL_TIMEOUT_MS,
      killSignal: 'SIGTERM',
      stdio: 'pipe',
    });
  }

  private async __useTypescript(params: __UseTypescriptParams) {
    const frameworks =
      params.projectType !== 'backend'
        ? FRONTEND_FRAMEWORKS.frameworks
        : BACKEND_FRAMEWORKS.frameworks;

    const frameworkFile = frameworks.find(
      (f) => f.name === params.selectedframework,
    );

    if (!frameworkFile) {
      throw new UnidentifiedTemplateError(
        `${chalk.bold('Unidentified template')}: ${chalk.bold(params.selectedframework)} file template is not defined.`,
      );
    }

    const frameworkPath = path.join(BASE_PATH, frameworkFile.path);

    const frameworkFiles = fse.readdirSync(frameworkPath, {
      withFileTypes: true,
    });

    const tsConfigFile = frameworkFiles.find((f) => f.name === 'tsconfig.json');

    if (!isUndefined(tsConfigFile)) {
      warnBox(
        'Warning Information',
        `${chalk.bold('tsconfig.json')} is exist on ${chalk.bold(params.projectName)}, means that ${chalk.bold('Typescript')} already installed.`,
      );
    }

    await this.__installTypescript({
      spinner: params.spinner,
      projectType: params.projectType,
      selectedFramework: params.selectedframework,
      selectedPackageManager: params.selectedPackageManager,
      desPath: params.desPath,
    });

    const executeConditioningPmCommand = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      false,
    );

    const initializeTsQuestion = await inquirer.prompt({
      name: 'addTsConfig',
      type: 'confirm',
      message: `Do you want us to execute ${executeConditioningPmCommand[0]} tsc --init in your project? (optional)`,
      default: false,
    });

    if (!initializeTsQuestion.addTsConfig) {
      warnBox(
        'Warning Information',
        `You can initialize ${chalk.bold('Typescript')} later.`,
      );
    } else {
      params.spinner.start(
        `Initializing ${chalk.bold('Typescript')} into ${chalk.bold(params.projectName)}, please wait for a moment.`,
      );

      await this.executePackageManager(
        // `pnpm dlx tsc` downloads the unrelated `tsc` package, so run the
        // TypeScript compiler installed in the project instead.
        params.selectedPackageManager === 'pnpm'
          ? (['pnpm', ['exec']] as const)
          : executeConditioningPmCommand,
        // Newer TypeScript versions generate `"types": []`, which hides @types/node.
        isBackend(params.projectType)
          ? [
              'tsc',
              '--init',
              '--types',
              'node',
              '--rootDir',
              '.',
              '--outDir',
              'dist',
            ]
          : ['tsc', '--init'],
        {
          cwd: params.desPath,
        },
      );

      params.spinner.succeed(
        `Initializing ${chalk.bold('Typescript')} succeed.`,
      );
    }

    const isJsBackend =
      isBackend(params.projectType) &&
      fse.existsSync(path.join(params.desPath, 'app.js'));

    params.spinner.start(`Start renaming .js files to .ts`);

    const renamePairs: [string, string][] = isBackend(params.projectType)
      ? [
          [
            path.join(params.desPath, 'app.js'),
            path.join(params.desPath, 'app.ts'),
          ],
        ]
      : [
          [
            path.join(params.desPath, 'src', 'main.js'),
            path.join(params.desPath, 'src', 'main.ts'),
          ],
          [
            path.join(params.desPath, 'src', 'counter.js'),
            path.join(params.desPath, 'src', 'counter.ts'),
          ],
        ];

    for (const [__sourcePath, __desPath] of renamePairs) {
      if (fse.existsSync(__sourcePath)) {
        params.spinner.start(
          `Renaming ${chalk.bold(__sourcePath)} to ${chalk.bold(__desPath)}.`,
        );

        fse.renameSync(__sourcePath, __desPath);

        params.spinner.succeed(
          `Renamed ${chalk.bold(__sourcePath)} → ${chalk.bold(__desPath)}.`,
        );
      }
    }

    params.spinner.succeed(
      `All file renames complete for ${chalk.bold(params.projectName)}.`,
    );

    if (isJsBackend) {
      await this.__setTypescriptScripts(params.desPath);
    }

    if (params.selectedframework === 'vanilla') {
      await this.__addVanillaTypescriptFiles(params.desPath);
    }
  }

  private async __setTypescriptScripts(desPath: string) {
    const packageJsonPath = path.join(desPath, 'package.json');
    const packageJson = await fse.readJSON(packageJsonPath);
    const hasTsConfig = await fse.pathExists(
      path.join(desPath, 'tsconfig.json'),
    );

    packageJson.main = 'dist/app.js';
    packageJson.scripts = {
      ...packageJson.scripts,
      // Without a tsconfig.json, tsc needs the entry file and options inline.
      // --ignoreConfig avoids an error when a parent folder has a tsconfig.json.
      build: hasTsConfig
        ? 'tsc'
        : 'tsc app.ts --ignoreConfig --outDir dist --module nodenext --target es2022 --types node --strict --skipLibCheck',
      start: 'node dist/app.js',
    };

    await fse.writeJSON(packageJsonPath, packageJson, { spaces: 2 });
  }

  private async __addVanillaTypescriptFiles(desPath: string) {
    // Replace the renamed JavaScript sources with their typed versions.
    await fse.copy(
      path.join(BASE_PATH, 'templates/addons/typescript/vanilla'),
      path.join(desPath, 'src'),
    );

    const indexHtmlPath = path.join(desPath, 'index.html');
    const indexHtml = await fse.readFile(indexHtmlPath, 'utf-8');
    await fse.writeFile(
      indexHtmlPath,
      indexHtml.replace('/src/main.js', '/src/main.ts'),
    );
  }

  // --------------------------------------------------------------------------
  // INSTALLATIONS / CONFIGS
  // --------------------------------------------------------------------------
  private async __installTypescript(params: __InstallTypescriptParams) {
    const executeInstallBasedOnPm = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      true,
    );
    const deps =
      TYPESCRIPT_DEFAULT_DEPENDENCIES[params.projectType][
        params.selectedFramework
      ] ?? [];

    for (const p of deps) {
      params.spinner.start(`Start installing ${chalk.bold(p)} package.`);

      const installArgs =
        params.selectedPackageManager === 'npm'
          ? ['install', '-D', p]
          : ['add', '-D', p];

      await this.executePackageManager(executeInstallBasedOnPm, installArgs, {
        cwd: params.desPath,
        timeout: INSTALL_TIMEOUT_MS,
        killSignal: 'SIGTERM',
        stdio: 'pipe',
      });

      params.spinner.succeed(`Installing ${chalk.bold(p)} package succeed.`);
    }
  }

  private async __installDependencies(params: __InstallDependenciesParams) {
    const executeInstallBasedOnPm = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      true,
    );

    params.spinner.start(
      `Installing ${chalk.bold(params.selectedDependencies.join(', '))}, please wait for a moment.`,
    );

    await this.executePackageManager(
      executeInstallBasedOnPm,
      params.selectedPackageManager === 'yarn'
        ? ['add', ...params.selectedDependencies]
        : ['install', '--save', ...params.selectedDependencies],
      {
        cwd: params.desPath,
        timeout: INSTALL_TIMEOUT_MS,
        killSignal: 'SIGTERM',
        stdio: 'pipe',
      },
    );

    const isPrettierSelected = params.selectedDependencies.includes('prettier');
    const isEsLintSelected = params.selectedDependencies.includes('eslint');
    const isWinstonSelected = params.selectedDependencies.includes('winston');

    if (isPrettierSelected) {
      await this.__installPrettier(params);
    }

    if (isEsLintSelected) {
      await this.__installEsLint(params);
    }

    if (isWinstonSelected) {
      await this.__installWinston(params);
    }

    params.spinner.succeed(`Installing all dependencies succeed.`);
  }

  private async __installPrettier(params: __InstallDependenciesParams) {
    const prettierTemplatesPath = path.join(
      BASE_PATH,
      'templates/addons/config',
    );
    const { sourcePath } = this.__findTemplate(
      prettierTemplatesPath,
      '.prettierrc',
    );
    const prettierFileDesPath = path.join(params.desPath, '.prettierrc');

    params.spinner.start(`Initializing ${chalk.bold('.prettierrc')} file.`);

    await fse.copy(sourcePath, prettierFileDesPath);

    params.spinner.succeed(
      `Adding ${chalk.bold('.prettierrc')} configuration completed.`,
    );
  }

  private async __installEsLint(params: __InstallDependenciesParams) {
    const executeInstallBasedOnPm = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      false,
    );

    const initializeEsLintQuestion = await inquirer.prompt({
      name: 'addESLintConfig',
      type: 'confirm',
      message: `Do you want us to execute ${executeInstallBasedOnPm[0]} eslint --init in your project? (optional)`,
      default: false,
    });

    if (!initializeEsLintQuestion.addESLintConfig) {
      warnBox(
        'Warning Information',
        `You can execute ${chalk.bold(`${executeInstallBasedOnPm[0]} eslint --init`)} later.`,
      );
      return;
    }

    await this.executePackageManager(
      executeInstallBasedOnPm,
      ['@eslint/create-config'],
      {
        cwd: params.desPath,
        stdio: 'inherit',
      },
    );

    await this.ensureJitiForTsEslintConfig(params);
  }

  private async __installWinston(params: __InstallDependenciesParams) {
    params.spinner.start('Configuring Winston logger...');

    const isUsingTypeScript = fse.existsSync(
      path.join(params.desPath, 'tsconfig.json'),
    );

    const snipperSrcPath = path.join(
      BASE_PATH,
      'templates',
      'addons',
      'config',
      'winston',
      isUsingTypeScript ? 'logger.ts' : 'logger.js',
    );

    const projectSrcDir = path.join(params.desPath, 'src');
    const loggerTargetFile = path.join(
      projectSrcDir,
      isUsingTypeScript ? 'logger.ts' : 'logger.js',
    );

    fse.ensureDirSync(projectSrcDir);

    // READ SNIPPET.
    let fileContent = fse.readFileSync(snipperSrcPath, 'utf-8');

    // REMOVE LEADING "//" EACH LINE
    const uncommented = fileContent
      .split('\n')
      .map((line) => line.replace(/^\/\/\s?/, ''))
      .join('\n');

    fse.writeFileSync(loggerTargetFile, uncommented, 'utf-8');

    params.spinner.succeed('Winston successfully configured!');
  }

  private async __updateDependencies(params: __UpdateDependenciesParams) {
    const updateDependenciesQuestion = await inquirer.prompt({
      name: 'updatePackages',
      type: 'confirm',
      message: `Do you want us to run ${params.selectedPackageManager} update? (optional)`,
      default: false,
    });

    if (!updateDependenciesQuestion.updatePackages) {
      warnBox('Warning Information', 'You can update the dependencies later.');
      return;
    }

    params.spinner.start(
      `Updating ${chalk.bold(
        params.projectName,
      )} dependencies, please wait for a moment.`,
    );

    let updateArgs = ['update'];

    if (params.selectedPackageManager === 'yarn') {
      const { stdout } = await execa('yarn', ['--version'], {
        cwd: params.desPath,
      });
      updateArgs = stdout.trim().startsWith('1.')
        ? ['upgrade']
        : ['up', '-R', '*'];
    }

    await execa(`${params.selectedPackageManager}`, updateArgs, {
      cwd: params.desPath,
    });

    params.spinner.succeed(
      `Updating ${chalk.bold(params.projectName)} dependencies succeed.`,
    );
  }

  private async __updatePackageMetadata(params: __UpdatePackageMetadataParams) {
    params.spinner.start(
      `Updating ${chalk.bold(
        params.projectName,
      )} package metadata, please wait for a moment.`,
    );

    const packageJsonFilePath = path.join(params.desPath, 'package.json');
    const packageJsonFile = await fse.readJSON(packageJsonFilePath);
    if (hasValue(params.optionValues.author)) {
      packageJsonFile.author = params.optionValues.author;
    }
    if (hasValue(params.optionValues.description)) {
      packageJsonFile.description = params.optionValues.description;
    }
    if (hasValue(params.optionValues.version)) {
      packageJsonFile.version = params.optionValues.version;
    }

    await fse.writeJSON(packageJsonFilePath, packageJsonFile, { spaces: 2 });

    params.spinner.succeed(
      `Updating ${chalk.bold(params.projectName)} package metadata succeed.`,
    );
  }

  // ------------------------------------------------------------------------
  // CACHE HELPERS
  // ------------------------------------------------------------------------
  private async __checkCacheReady(
    cacheBasePath: string,
    cacheTtlMs: number,
  ): Promise<void> {
    await fse.ensureDir(cacheBasePath);
    await this.__clearCache(cacheBasePath, cacheTtlMs);
  }

  private async __clearCache(
    cacheBasePath: string,
    cacheTtlMs: number,
  ): Promise<void> {
    const isPathExist = await fse.pathExists(cacheBasePath);

    if (!isPathExist) {
      await fse.ensureDir(cacheBasePath);
    }

    const types = await fse.readdir(cacheBasePath);
    const now = Date.now();

    for (const type of types) {
      const typeDir = path.join(cacheBasePath, type);
      const statType = await fse.stat(typeDir).catch(() => null);

      if (!statType || !statType.isDirectory()) continue;

      const entries = await fse.readdir(typeDir);

      for (const name of entries) {
        const entryPath = path.join(typeDir, name);

        try {
          const statEntry = await fse.stat(entryPath);
          const age = now - statEntry.birthtimeMs;

          if (age > cacheTtlMs) {
            await fse.remove(entryPath);
          }
        } catch (error: Mixed) {
          continue;
        }
      }
    }
  }

  private async __storeCachedProject(
    cacheBasePath: string,
    cacheTtlMs: number,
    projectType: string,
    srcPath: string,
    nameBase: string,
  ): Promise<string> {
    await this.__checkCacheReady(cacheBasePath, cacheTtlMs);

    const typeDir = path.join(cacheBasePath, projectType);
    await fse.ensureDir(typeDir);

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeBase = nameBase.replace(/[^a-z0-9_-]/gi, '-').toLowerCase();
    const cacheFolderName = `${safeBase}-${timestamp}`;
    const desPath = path.join(typeDir, cacheFolderName);

    await fse.copy(srcPath, desPath);
    return desPath;
  }

  private __findTemplate(basePath: string, filename: string) {
    __pathNotFound(basePath);

    const names = this.readDirCached(basePath);
    const found = names.find((name) => name === filename);

    if (!found) {
      throw new UnidentifiedTemplateError(
        `${chalk.bold('Unidentified template')}: ${chalk.bold(
          filename,
        )} file template is not defined.`,
      );
    }

    return {
      sourcePath: path.join(basePath, found),
      name: found,
    };
  }

  private async __copyWithSpinner(
    spinner: Ora,
    label: string,
    sourcePath: string,
    targetPath: string,
  ) {
    spinner.start(
      `Copying ${chalk.bold(label)} into ${chalk.bold(targetPath)}...`,
    );
    await fse.copy(sourcePath, targetPath);
    spinner.succeed(`Copying ${chalk.bold(label)} succeed.`);
  }

  private __choosePackageManagerCommand(
    packageManager: string,
    forInstall: boolean = true,
  ): readonly [string, string[]] {
    if (forInstall) {
      return packageManager === 'npm'
        ? (['npm', []] as const)
        : packageManager === 'pnpm'
          ? (['pnpm', []] as const)
          : packageManager === 'yarn'
            ? (['yarn', []] as const)
            : (['bun', []] as const);
    }

    // Yarn Classic has no `dlx`, so yarn projects use npx here.
    return packageManager === 'npm' || packageManager === 'yarn'
      ? (['npx', []] as const)
      : packageManager === 'pnpm'
        ? (['pnpm', ['dlx']] as const)
        : (['bunx', []] as const);
  }

  // ------------------------------------------------------------------------
  // TEMPLATE PATH GETTERS
  // ------------------------------------------------------------------------
  private __getDockerPaths(filename: string, desPath: string) {
    const dockerTemplatesPath = path.join(BASE_PATH, 'templates/addons/docker');
    const { sourcePath } = this.__findTemplate(dockerTemplatesPath, filename);

    return {
      sourcePath,
      desPath: path.join(desPath, filename),
    };
  }

  private __getReadmePaths(filename: string, desPath: string) {
    const readmeTemplatesPath = path.join(BASE_PATH, 'templates/addons/others');
    const { sourcePath } = this.__findTemplate(readmeTemplatesPath, filename);

    return {
      sourcePath,
      desPath: path.join(desPath, filename),
    };
  }

  private __getEnvPaths(filename: string, desPath: string) {
    const envTemplatesPath = path.join(BASE_PATH, 'templates/addons/config');
    const { sourcePath } = this.__findTemplate(envTemplatesPath, filename);

    return {
      sourcePath,
      desPath: path.join(desPath, filename),
    };
  }

  // ------------------------------------------------------------------------
  // MICRO HELPERS
  // ------------------------------------------------------------------------
  private readDirCached(dir: string): string[] {
    const cached = this.#templateCache.get(dir);

    if (cached) return cached;

    const entries = fse.readdirSync(dir);
    this.#templateCache.set(dir, entries);

    return entries;
  }

  private executePackageManager(
    command: readonly [string, string[]],
    args: string[],
    options: Options,
  ) {
    const [cmd, prefixArgs] = command;
    return execa(cmd, [...prefixArgs, ...args], options);
  }

  private async ensureJitiForTsEslintConfig(
    params: __InstallDependenciesParams,
  ) {
    const tsConfigCandidates = [
      'eslint.config.ts',
      'eslint.config.mts',
      'eslint.config.cts',
    ] as const;

    const hasTsConfig = tsConfigCandidates.some((filename) =>
      fse.existsSync(path.join(params.desPath, filename)),
    );

    if (!hasTsConfig) {
      return;
    }

    const packageJsonPath = path.join(params.desPath, 'package.json');
    const packageJson = await fse.readJSON(packageJsonPath).catch(() => null);

    const alreadyHasJiti =
      packageJson?.dependencies?.jiti ?? packageJson?.devDependencies?.jiti;

    if (alreadyHasJiti) {
      return;
    }

    const executeInstallBasedOnPm = this.__choosePackageManagerCommand(
      params.selectedPackageManager,
      true,
    );

    params.spinner.start(
      `Detected ${chalk.bold('eslint.config.ts')}, installing ${chalk.bold('jiti')} so ESLint can load it...`,
    );

    const installArgs =
      params.selectedPackageManager === 'npm'
        ? ['install', '-D', 'jiti']
        : ['add', '-D', 'jiti'];

    await this.executePackageManager(executeInstallBasedOnPm, installArgs, {
      cwd: params.desPath,
      timeout: INSTALL_TIMEOUT_MS,
      killSignal: 'SIGTERM',
      stdio: 'pipe',
    });

    params.spinner.succeed(
      `${chalk.bold('jiti')} installed — ${chalk.bold('eslint.config.ts')} is now loadable.`,
    );
  }
}
