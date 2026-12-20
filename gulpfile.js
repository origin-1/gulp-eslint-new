'use strict';

const { parallel, series, src, task } = require('gulp');

task
(
    'clean',
    async () =>
    {
        const { promises: { rm } } = require('fs');

        const options = { force: true, recursive: true };
        await rm('coverage', options);
    },
);

task
(
    'lint',
    () =>
    {
        const gulpESLintNew = require('gulp-eslint-new');

        const stream =
        src
        (
            [
                '!coverage/**',
                '!example/demo/**',
                '!node_modules/**',
                '**/*.{js,json,ts}',
                'test/**/.eslintrc{,.js}',
            ],
        )
        .pipe
        (
            gulpESLintNew
            ({ overrideConfigFile: 'eslint.config.js', configType: 'flat', warnIgnored: true }),
        )
        .pipe(gulpESLintNew.format('compact'))
        .pipe(gulpESLintNew.failAfterError());
        return stream;
    },
);

task
(
    'test',
    async () =>
    {
        const { default: c8js } = await import('c8js');
        const mochaPath = require.resolve('mocha/bin/mocha');
        await c8js
        (
            mochaPath,
            ['--check-leaks', 'test/*.spec.js'],
            {
                all:            true,
                reporter:       ['html', 'text-summary'],
                src:            'lib',
                useC8Config:    false,
                watermarks:
                {
                    branches:   [90, 100],
                    functions:  [90, 100],
                    lines:      [90, 100],
                    statements: [90, 100],
                },
            },
        );
    },
);

function tsCheck(ts, tsConfigPath, compilerOptions)
{
    const { dirname } = require('path');
    const
    {
        createDiagnosticReporter,
        createProgram,
        getPreEmitDiagnostics,
        parseJsonConfigFileContent,
        readConfigFile,
        sys,
    } =
    ts;

    const tsConfig = readConfigFile(tsConfigPath, sys.readFile);
    tsConfig.config.compilerOptions = compilerOptions;
    const basePath = dirname(tsConfigPath);
    const { fileNames, options } = parseJsonConfigFileContent(tsConfig.config, sys, basePath);
    const program = createProgram(fileNames, options);
    const diagnostics = getPreEmitDiagnostics(program);
    const reporter = createDiagnosticReporter(sys, true);
    diagnostics.forEach(reporter);
    return diagnostics.length;
}

async function tsCheckNative(tsPkgName, tsConfigPath, compilerOptions)
{
    const { API, formatDiagnosticsWithColorAndContext } = await import(`${tsPkgName}/sync`);

    const api = new API();
    try
    {
        const tsConfig = api.readConfigFile(tsConfigPath);
        tsConfig.config.compilerOptions = compilerOptions;
        const { fileNames, options } =
        api.parseJsonConfigFileContent(tsConfig.config, { configFileName: tsConfigPath });
        const program = api.createProgram(fileNames, options);
        const diagnostics =
        [
            ...program.getProgramDiagnostics(),
            ...program.getSyntacticDiagnostics(),
            ...program.getGlobalDiagnostics(),
            ...program.getSemanticDiagnostics(),
        ];
        if (diagnostics.length)
            process.stdout.write(formatDiagnosticsWithColorAndContext(diagnostics, program));
        return diagnostics.length;
    }
    finally
    {
        api.close();
    }
}

function tsTest(tsVersion, tsPkgName, { checkLib = false, typesPkgName } = { })
{
    async function task()
    {
        const { dirname, join } = require('path');
        const ts = require(tsPkgName);

        const pkgPath = __dirname;
        const tsConfigPath = join(pkgPath, 'test/tsconfig.json');
        const compilerOptions = { };
        if (checkLib)
            compilerOptions.skipLibCheck = false;
        if (typesPkgName)
        {
            const typesPkgJsonPath = require.resolve(`${typesPkgName}/package.json`);
            const typesPkgPath = dirname(typesPkgJsonPath);
            compilerOptions.paths = { eslint: [typesPkgPath] };
        }
        const diagnosticCount =
        ts.createProgram ?
        tsCheck(ts, tsConfigPath, compilerOptions) :
        await tsCheckNative(tsPkgName, tsConfigPath, compilerOptions);
        if (diagnosticCount)
            throw Error('TypeScript compilation failed');
    }

    const taskName = `ts-test/${tsVersion}`;
    Object.defineProperty(task, 'name', { value: taskName });
    return task;
}

task
(
    'ts-test',
    series
    (
        tsTest('5.0',       'typescript_5.0'),
        tsTest('5',         'typescript_5', { checkLib: true }),
        tsTest('6',         'typescript',   { checkLib: true }),
        tsTest('6/9.10',    'typescript',   { checkLib: true, typesPkgName: 'eslint-9.10' }),
        tsTest('6/9.x',     'typescript',   { checkLib: true, typesPkgName: 'eslint-9.x' }),
        tsTest('7',         'typescript_7', { checkLib: true }),
    ),
);

task('default', series('clean', parallel('lint', 'ts-test'), 'test'));
