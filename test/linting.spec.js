'use strict';

const { ESLINT_PKG, organizeOptions }   = require('#util');

const
{
    createVinylDirectory,
    createVinylFile,
    finishStream,
    isESLint10Supported,
    isESLint9Supported,
    isESLintSupported,
    isEmptyArray,
} =
require('./test-util');

const { strict: assert }                = require('assert');
const gulpESLintNew                     = require('gulp-eslint-new');
const { join, resolve }                 = require('path');
const { satisfies }                     = require('semver');
const { Readable }                      = require('stream');
const VinylFile                         = require('vinyl');

async function testConfig(options)
{
    const filePath = 'file.js';
    const file = createVinylFile(filePath, 'var foo = bar(\'Hi\');');
    await finishStream(gulpESLintNew(options).end(file));
    assert.equal(file.eslint.filePath, file.path);
    assert(Array.isArray(file.eslint.messages));
    assert.equal(file.eslint.messages.length, 2);
    const [message1, message2] = file.eslint.messages;
    assert.equal(typeof message1.message, 'string');
    assert.equal(message1.line, 1);
    assert.equal(typeof message1.column, 'number');
    assert.equal(message1.ruleId, 'no-unused-vars');
    assert.equal(message1.severity, 2);
    assert.equal(typeof message2.message, 'string');
    assert.equal(message2.line, 1);
    assert.equal(typeof message2.column, 'number');
    assert.equal(message2.ruleId, 'eol-last');
    assert.equal(message2.severity, 2);
}

async function testIgnoreByPath(options, dataList)
{
    const stream = gulpESLintNew(options);
    for (const data of dataList)
    {
        const file =
        data.file =
        createVinylFile(join('__CWD__', data.filePath), '');
        stream.write(file);
    }
    await finishStream(stream.end());
    for (const { file, filePath, expectedMessage } of dataList)
    {
        const message = `for file "${filePath}"`;
        assert.equal(file.eslint.filePath, file.path,                       message);
        assert(Array.isArray(file.eslint.messages),                         message);
        assert.equal(file.eslint.messages.length,       1,                  message);
        assert.equal(file.eslint.messages[0].fatal,     false,              message);
        assert.equal(file.eslint.messages[0].message,   expectedMessage,    message);
        assert.equal(file.eslint.messages[0].ruleId,    null,               message);
        assert.equal(file.eslint.messages[0].severity,  1,                  message);
        assert.equal(file.eslint.errorCount,            0,                  message);
        assert.equal(file.eslint.warningCount,          1,                  message);
        assert.equal(file.eslint.fixableErrorCount,     0,                  message);
        assert.equal(file.eslint.fixableWarningCount,   0,                  message);
        assert.equal(file.eslint.fatalErrorCount,       0,                  message);
    }
}

describe
(
    'gulp-eslint-new plugin',
    () =>
    {
        function testCommonLinting(eslintPkg, useEslintrcConfig)
        {
            it
            (
                'should produce an expected result',
                async () =>
                {
                    const file =
                    createVinylFile('use-strict.js', '/* eslint-disable strict */\nvar x = 1;');
                    const options =
                    useEslintrcConfig ?
                    {
                        [ESLINT_PKG]:   eslintPkg,
                        baseConfig:
                        { rules: { 'no-sync': 1, 'no-var': 2, 'strict': [2, 'global'] } },
                        configType:     'eslintrc',
                        useEslintrc:    false,
                    } :
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        overrideConfig:
                        {
                            languageOptions: { sourceType: 'script' },
                            rules:
                            { 'no-sync': 1, 'no-var': 2, 'strict': [2, 'global'] },
                        },
                        overrideConfigFile: true,
                    };
                    await finishStream(gulpESLintNew(options).end(file));
                    assert.equal(file.eslint.filePath, file.path);
                    assert(Array.isArray(file.eslint.messages));
                    assert.equal(file.eslint.messages.length, 1);
                    const [message] = file.eslint.messages;
                    assert.equal(typeof message.message, 'string');
                    assert.equal(typeof message.line, 'number');
                    assert.equal(typeof message.column, 'number');
                    assert.equal(message.ruleId, 'no-var');
                    assert.equal(message.severity, 2);
                    const eslintVersion = file._eslintInfo.eslint.constructor.version;
                    if (satisfies(eslintVersion, useEslintrcConfig ? '>=8.8' : '>=8.23'))
                    {
                        assert(Array.isArray(file.eslint.suppressedMessages));
                        assert.equal(file.eslint.suppressedMessages.length, 1);
                        const [suppressedMessage] = file.eslint.suppressedMessages;
                        assert.equal(suppressedMessage.ruleId, 'strict');
                        assert.equal(suppressedMessage.severity, 2);
                    }
                    assert(Array.isArray(file.eslint.usedDeprecatedRules));
                    assert.equal(file.eslint.usedDeprecatedRules.length, 1);
                    assert.equal(file.eslint.usedDeprecatedRules[0].ruleId, 'no-sync');
                },
            );

            it
            (
                'should attach ESLint information to a file',
                async () =>
                {
                    const file = createVinylFile('file.js', '');
                    const options =
                    useEslintrcConfig ?
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'eslintrc',
                        cwd:                __dirname,
                        fix:                false,
                        overrideConfigFile: join(__dirname, 'config/eslintrc-config.js'),
                        useEslintrc:        false,
                    } :
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        cwd:                __dirname,
                        fix:                false,
                        overrideConfigFile: join(__dirname, 'config/flat-config.js'),
                    };
                    await finishStream(gulpESLintNew(options).end(file));
                    const eslintInfo = file._eslintInfo;
                    assert.equal(eslintInfo.cwd, options.cwd);
                    assert.equal(eslintInfo.fix, false);
                    assert.equal(eslintInfo.overrideConfigFile, options.overrideConfigFile);
                },
            );

            it
            (
                'should replace the properties set by a previous run',
                async () =>
                {
                    const file = createVinylFile('file.js', 'foo ');
                    const rules1 = { 'no-trailing-spaces': 2, 'no-undef': 1 };
                    const options1 =
                    useEslintrcConfig ?
                    {
                        [ESLINT_PKG]:   eslintPkg,
                        baseConfig:     { rules: rules1 },
                        configType:     'eslintrc',
                        fix:            true,
                        useEslintrc:    false,
                    } :
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        fix:                true,
                        overrideConfig:     { rules: rules1 },
                        overrideConfigFile: true,
                    };
                    await finishStream(gulpESLintNew(options1).end(file));
                    const { eslint: result1, _eslintInfo: eslintInfo1 } = file;
                    assert.equal(result1.messages.length, 1);
                    assert.equal(result1.messages[0].ruleId, 'no-undef');
                    assert.equal(result1.errorCount, 0);
                    assert.equal(result1.warningCount, 1);
                    assert.equal(result1.fixed, true);
                    assert.equal(result1.output, 'foo');
                    assert(eslintInfo1);
                    assert.equal(file.contents.toString(), 'foo');
                    const rules2 = { 'no-unused-expressions': 2, 'semi': 2 };
                    const options2 =
                    useEslintrcConfig ?
                    {
                        [ESLINT_PKG]:   eslintPkg,
                        baseConfig:     { rules: rules2 },
                        configType:     'eslintrc',
                        fix:            true,
                        useEslintrc:    false,
                    } :
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        fix:                true,
                        overrideConfig:     { rules: rules2 },
                        overrideConfigFile: true,
                    };
                    await finishStream(gulpESLintNew(options2).end(file));
                    const { eslint: result2, _eslintInfo: eslintInfo2 } = file;
                    assert.notEqual(result2, result1);
                    assert.equal(result2.filePath, file.path);
                    assert.equal(result2.messages.length, 1);
                    assert.equal(result2.messages[0].ruleId, 'no-unused-expressions');
                    assert.equal(result2.errorCount, 1);
                    assert.equal(result2.warningCount, 0);
                    assert.equal(result2.fixed, true);
                    assert.equal(result2.output, 'foo;');
                    assert(eslintInfo2);
                    assert.notEqual(eslintInfo2, eslintInfo1);
                    assert.notEqual(eslintInfo2.eslint, eslintInfo1.eslint);
                    assert.equal(file.contents.toString(), 'foo;');
                    await finishStream(gulpESLintNew(options2).end(file));
                    const { eslint: result3, _eslintInfo: eslintInfo3 } = file;
                    assert.notEqual(result3, result2);
                    assert.equal(result3.filePath, file.path);
                    assert.equal(result3.messages.length, 1);
                    assert.equal(result3.messages[0].ruleId, 'no-unused-expressions');
                    assert.equal(result3.errorCount, 1);
                    assert.equal(result3.warningCount, 0);
                    assert(!('fixed' in file.eslint));
                    assert(!('output' in file.eslint));
                    assert(eslintInfo3);
                    assert.notEqual(eslintInfo3, eslintInfo2);
                    assert.notEqual(eslintInfo3.eslint, eslintInfo2.eslint);
                    assert.equal(file.contents.toString(), 'foo;');
                },
            );

            describe
            (
                '"overrideConfig" option',
                () =>
                {
                    it
                    (
                        'when invalid, should throw an error',
                        () =>
                        {
                            const overrideConfig = () => { };
                            const options =
                            useEslintrcConfig ?
                            { [ESLINT_PKG]: eslintPkg, configType: 'eslintrc', overrideConfig } :
                            { [ESLINT_PKG]: eslintPkg, configType: 'flat', overrideConfig };
                            assert.throws
                            (
                                () => gulpESLintNew(options),
                                ({ code, constructor: { name } }) =>
                                code === 'ESLINT_INVALID_OPTIONS' &&
                                name === 'ESLintInvalidOptionsError',
                            );
                        },
                    );
                },
            );

            describe
            (
                '"overrideConfigFile" should work',
                () =>
                {
                    it
                    (
                        'with an absolute path',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'eslintrc',
                                overrideConfigFile: join(__dirname, 'config/eslintrc-config.js'),
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfigFile: join(__dirname, 'config/flat-config.js'),
                            };
                            await testConfig(options);
                        },
                    );

                    it
                    (
                        'with a relative path',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'eslintrc',
                                cwd:                __dirname,
                                overrideConfigFile: 'config/eslintrc-config.js',
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                cwd:                __dirname,
                                overrideConfigFile: 'config/flat-config.js',
                            };
                            await testConfig(options);
                        },
                    );
                },
            );

            describe
            (
                '"fix" option',
                () =>
                {
                    it
                    (
                        'when true, should update buffered contents',
                        async () =>
                        {
                            const file = createVinylFile('fixable.js', 'var x = 0; ');
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                baseConfig:         { rules: { 'no-trailing-spaces': 2 } },
                                configType:         'eslintrc',
                                fix:                true,
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                fix:                true,
                                overrideConfig:     { rules: { 'no-trailing-spaces': 2 } },
                                overrideConfigFile: true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                            assert.equal(file.eslint.errorCount, 0);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 0);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert.equal(file.eslint.fixed, true);
                            assert.equal(file.eslint.output, 'var x = 0;');
                            assert.equal(file.contents.toString(), 'var x = 0;');
                        },
                    );

                    it
                    (
                        'when a function, should update buffered contents',
                        async () =>
                        {
                            const file = createVinylFile('fixable.js', 'var x = 0; \nvar y = 1; ');
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                baseConfig:         { rules: { 'no-trailing-spaces': 2 } },
                                configType:         'eslintrc',
                                fix:                ({ line }) => line > 1,
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                fix:                ({ line }) => line > 1,
                                overrideConfig:     { rules: { 'no-trailing-spaces': 2 } },
                                overrideConfigFile: true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(Array.isArray(file.eslint.messages));
                            assert.equal(file.eslint.messages.length, 1);
                            assert.equal(file.eslint.errorCount, 1);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 1);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert.equal(file.eslint.fixed, true);
                            assert.equal(file.eslint.output, 'var x = 0; \nvar y = 1;');
                            assert.equal(file.contents.toString(), 'var x = 0; \nvar y = 1;');
                        },
                    );

                    it
                    (
                        'when invalid, should throw an error',
                        () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            { [ESLINT_PKG]: eslintPkg, configType: 'eslintrc', fix: null } :
                            { [ESLINT_PKG]: eslintPkg, configType: 'flat', fix: null };
                            assert.throws
                            (
                                () => gulpESLintNew(options),
                                ({ code, constructor: { name } }) =>
                                code === 'ESLINT_INVALID_OPTIONS' &&
                                name === 'ESLintInvalidOptionsError',
                            );
                        },
                    );
                },
            );

            describe
            (
                '"quiet" option',
                () =>
                {
                    it
                    (
                        'when true, should remove warnings',
                        async () =>
                        {
                            const file =
                            createVinylFile
                            ('invalid.js', 'a = 01;\nb = 02; // eslint-disable-line');
                            const options =
                            useEslintrcConfig
                            ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                baseConfig:
                                { rules: { 'no-octal': 2, 'no-undef': 1, 'semi-style': 1 } },
                                configType:     'eslintrc',
                                quiet:          true,
                                useEslintrc:    false,
                            }
                            :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfig:
                                {
                                    languageOptions: { sourceType: 'script' },
                                    rules:
                                    { 'no-octal': 2, 'no-undef': 1, 'semi-style': 1 },
                                },
                                overrideConfigFile: true,
                                quiet:              true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(Array.isArray(file.eslint.messages));
                            assert.equal(file.eslint.messages.length, 1);
                            assert.equal(file.eslint.errorCount, 1);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 0);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            const eslintVersion = file._eslintInfo.eslint.constructor.version;
                            if (satisfies(eslintVersion, useEslintrcConfig ? '>=8.8' : '>=8.23'))
                            {
                                assert(Array.isArray(file.eslint.suppressedMessages));
                                assert.equal(file.eslint.suppressedMessages.length, 1);
                                assert.equal
                                (file.eslint.suppressedMessages[0].ruleId, 'no-octal');
                            }
                            if (satisfies(eslintVersion, '>=8.53'))
                            {
                                assert.equal(file.eslint.usedDeprecatedRules.length, 1);
                                assert
                                (Array.isArray(file.eslint.usedDeprecatedRules[0].replacedBy));
                                assert.equal
                                (file.eslint.usedDeprecatedRules[0].ruleId, 'semi-style');
                            }
                            else
                                assert.equal(file.eslint.usedDeprecatedRules.length, 0);
                        },
                    );

                    it
                    (
                        'when a function, should filter messages',
                        async () =>
                        {
                            const file =
                            createVinylFile
                            ('invalid.js', 'a = 01;\nb = 02; // eslint-disable-line');
                            const options =
                            useEslintrcConfig
                            ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                baseConfig:
                                { rules: { 'no-octal': 2, 'no-undef': 1, 'semi-style': 1 } },
                                configType:     'eslintrc',
                                quiet:          ({ severity }) => severity === 1,
                                useEslintrc:    false,
                            }
                            :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfig:
                                {
                                    languageOptions: { sourceType: 'script' },
                                    rules:
                                    { 'no-octal': 2, 'no-undef': 1, 'semi-style': 1 },
                                },
                                overrideConfigFile: true,
                                quiet:              ({ severity }) => severity === 1,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(Array.isArray(file.eslint.messages));
                            assert.equal(file.eslint.messages.length, 1);
                            assert.equal(file.eslint.errorCount, 0);
                            assert.equal(file.eslint.warningCount, 1);
                            assert.equal(file.eslint.fixableErrorCount, 0);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert(Array.isArray(file.eslint.usedDeprecatedRules));
                            const eslintVersion = file._eslintInfo.eslint.constructor.version;
                            if (satisfies(eslintVersion, useEslintrcConfig ? '>=8.8' : '>=8.23'))
                            {
                                assert(Array.isArray(file.eslint.suppressedMessages));
                                assert.equal(file.eslint.suppressedMessages.length, 1);
                                assert.equal
                                (file.eslint.suppressedMessages[0].ruleId, 'no-undef');
                            }
                            if (satisfies(eslintVersion, '>=8.53'))
                            {
                                assert.equal(file.eslint.usedDeprecatedRules.length, 1);
                                assert
                                (Array.isArray(file.eslint.usedDeprecatedRules[0].replacedBy));
                                assert.equal
                                (file.eslint.usedDeprecatedRules[0].ruleId, 'semi-style');
                            }
                            else
                                assert.equal(file.eslint.usedDeprecatedRules.length, 0);
                        },
                    );

                    it
                    (
                        'when true, should not fix warnings',
                        async () =>
                        {
                            const file = createVinylFile('fixable.js', 'var x = 0; ');
                            const rules = { 'eol-last': 1, 'no-trailing-spaces': 2 };
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                baseConfig:         { rules },
                                configType:         'eslintrc',
                                fix:                true,
                                quiet:              true,
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                fix:                true,
                                overrideConfig:     { rules },
                                overrideConfigFile: true,
                                quiet:              true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                            assert.equal(file.eslint.errorCount, 0);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 0);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert.equal(file.eslint.fixed, true);
                            assert.equal(file.eslint.output, 'var x = 0;');
                            assert.equal(file.contents.toString(), 'var x = 0;');
                        },
                    );

                    it
                    (
                        'when a function, should fix only unfiltered messages',
                        async () =>
                        {
                            const file = createVinylFile('fixable.js', 'var x = 0; ');
                            const rules = { 'eol-last': 1, 'no-trailing-spaces': 2 };
                            const quiet = ({ severity }) => severity === 1;
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                baseConfig:         { rules },
                                configType:         'eslintrc',
                                fix:                true,
                                quiet,
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                fix:                true,
                                overrideConfig:     { rules },
                                overrideConfigFile: true,
                                quiet,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                            assert.equal(file.eslint.errorCount, 0);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 0);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert.equal(file.eslint.fixed, true);
                            assert.equal(file.eslint.output, 'var x = 0; \n');
                            assert.equal(file.contents.toString(), 'var x = 0; \n');
                        },
                    );

                    it
                    (
                        'when true, should fix only errors accepted by a "fix" function',
                        async () =>
                        {
                            const file = createVinylFile('fixable.js', 'var x = 0; ');
                            const rules = { 'eol-last': 1, 'no-trailing-spaces': 2 };
                            const fix = ({ ruleId }) => ruleId === 'eol-last';
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                baseConfig:         { rules },
                                configType:         'eslintrc',
                                fix,
                                quiet:              true,
                                useEslintrc:        false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                fix,
                                overrideConfig:     { rules },
                                overrideConfigFile: true,
                                quiet:              true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(Array.isArray(file.eslint.messages));
                            assert.equal(file.eslint.messages.length, 1);
                            assert.equal(file.eslint.messages[0].ruleId, 'no-trailing-spaces');
                            assert.equal(file.eslint.errorCount, 1);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 1);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                            assert(!('fixed' in file.eslint));
                            assert(!('output' in file.eslint));
                            assert.equal(file.contents.toString(), 'var x = 0; ');
                        },
                    );

                    it
                    (
                        'when true, should remove the warning for an ignored file',
                        async () =>
                        {
                            const file = createVinylFile('node_modules/file.js', '');
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                quiet:          true,
                                useEslintrc:    false,
                                warnIgnored:    true,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfigFile: true,
                                quiet:              true,
                                warnIgnored:        true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                            assert.equal(file.eslint.errorCount, 0);
                            assert.equal(file.eslint.warningCount, 0);
                            assert(file._eslintInfo);
                        },
                    );

                    it
                    (
                        'when a function, should filter the warning for an ignored file',
                        async () =>
                        {
                            const file = createVinylFile('node_modules/file.js', '');
                            const filteredMessages = [];
                            const quiet =
                            message =>
                            {
                                filteredMessages.push(message);
                                return false;
                            };
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                quiet,
                                useEslintrc:    false,
                                warnIgnored:    true,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfigFile: true,
                                quiet,
                                warnIgnored:        true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(filteredMessages.length, 1);
                            const [message] = filteredMessages;
                            assert.equal(message.ruleId, null);
                            assert.equal(message.severity, 1);
                            assert.match(message.message, /^File ignored/);
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                            assert.equal(file.eslint.warningCount, 0);
                        },
                    );
                },
            );

            describe
            (
                '"warnIgnored" option',
                () =>
                {
                    it
                    (
                        'when not specified, should not warn about an ignored file',
                        async () =>
                        {
                            const file = createVinylFile('node_modules/file.js', '');
                            const options =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                useEslintrc:    false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfigFile: true,
                            };
                            await finishStream(gulpESLintNew(options).end(file));
                            assert.equal(file.eslint, undefined);
                        },
                    );

                    it
                    (
                        'when not specified, should detach a previous result from an ignored file',
                        async () =>
                        {
                            const file = createVinylFile('file.js', '');
                            const options1 =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                useEslintrc:    false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfigFile: true,
                            };
                            await finishStream(gulpESLintNew(options1).end(file));
                            assert(file.eslint);
                            assert(file._eslintInfo);
                            const options2 =
                            useEslintrcConfig ?
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                baseConfig:     { ignorePatterns: ['file.js'] },
                                useEslintrc:    false,
                            } :
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfig:     { ignores: ['**/file.js'] },
                                overrideConfigFile: true,
                            };
                            await finishStream(gulpESLintNew(options2).end(file));
                            assert(!('eslint' in file));
                            assert(!('_eslintInfo' in file));
                        },
                    );
                },
            );
        }

        function testEslintrcLinting(eslintPkg)
        {
            it
            (
                'should ignore files by path',
                async () =>
                {
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'eslintrc',
                        cwd:                resolve('__CWD__'),
                        baseConfig:         { ignorePatterns: ['ignored-*', '.eslintrc.*'] },
                        useEslintrc:        false,
                        warnIgnored:        true,
                    };
                    const dataList =
                    [
                        {
                            filePath: '.git/file1.js',
                            expectedMessage:
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        },
                        {
                            filePath: 'node_modules/file2.js',
                            expectedMessage:
                            'File ignored by default. Use a negated ignore pattern like ' +
                            '"!**/node_modules/*" to override.',
                        },
                        {
                            filePath: 'node_modules_bak/ignored-file3.js',
                            expectedMessage:
                            'File ignored because of a matching ignore pattern. Set "ignore" ' +
                            'option to false to override.',
                        },
                        {
                            filePath: '.file4.js',
                            expectedMessage:
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        },
                        {
                            filePath: '..file5.js',
                            expectedMessage:
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        },
                        {
                            filePath: '.eslintrc.js',
                            expectedMessage:
                            'File ignored because of a matching ignore pattern. Set "ignore" ' +
                            'option to false to override.',
                        },
                    ];
                    await testIgnoreByPath(options, dataList);
                },
            );

            describe
            (
                '.eslintignore',
                () =>
                {
                    it
                    (
                        'should ignore a file',
                        async () =>
                        {
                            const file = createVinylFile('ignored.js', '');
                            await finishStream
                            (
                                gulpESLintNew
                                (
                                    {
                                        [ESLINT_PKG]:   eslintPkg,
                                        configType:     'eslintrc',
                                        cwd:            resolve('eslintignore'),
                                        useEslintrc:    false,
                                    },
                                )
                                .end(file),
                            );
                            assert(!file.eslint);
                        },
                    );

                    it
                    (
                        'should unignore a file',
                        async () =>
                        {
                            const file =
                            createVinylFile('project/node_modules/dependency/index.js', '');
                            await finishStream
                            (
                                gulpESLintNew
                                (
                                    {
                                        [ESLINT_PKG]:   eslintPkg,
                                        configType:     'eslintrc',
                                        cwd:            resolve('eslintignore'),
                                        useEslintrc:    false,
                                    },
                                )
                                .end(file),
                            );
                            assert(file.eslint);
                        },
                    );
                },
            );

            it
            (
                '"reportUnusedDisableDirectives" option should be considered',
                async () =>
                {
                    const file = createVinylFile('file.js', '// eslint-disable-line');
                    const options =
                    {
                        [ESLINT_PKG]:                   eslintPkg,
                        configType:                     'eslintrc',
                        reportUnusedDisableDirectives:  'warn',
                        useEslintrc:                    false,
                    };
                    await finishStream(gulpESLintNew(options).end(file));
                    assert.equal(file.eslint.filePath, file.path);
                    assert(Array.isArray(file.eslint.messages));
                    assert.equal(file.eslint.messages.length, 1);
                    const [message] = file.eslint.messages;
                    assert.equal
                    (
                        message.message,
                        'Unused eslint-disable directive (no problems were reported).',
                    );
                    assert.equal(message.line, 1);
                    assert.equal(message.column, 1);
                    assert.equal(message.ruleId, null);
                    assert.equal(message.severity, 1);
                },
            );

            it
            (
                '"rulePaths" option should be considered',
                async () =>
                {
                    const file = createVinylFile('file.js', '');
                    await finishStream
                    (
                        gulpESLintNew
                        (
                            {
                                [ESLINT_PKG]:   eslintPkg,
                                configType:     'eslintrc',
                                overrideConfig: { rules: { 'ok': 'error' } },
                                rulePaths:      ['../custom-rules'],
                                useEslintrc:    false,
                            },
                        )
                        .end(file),
                    );
                    assert.equal(file.eslint.filePath, file.path);
                    assert(isEmptyArray(file.eslint.messages));
                },
            );

            describe
            (
                '"extends" should work',
                () =>
                {
                    it
                    (
                        'with an absolute path',
                        async () =>
                        {
                            await testConfig
                            (
                                {
                                    [ESLINT_PKG]:   eslintPkg,
                                    baseConfig:
                                    { extends: join(__dirname, 'config/eslintrc-config.js') },
                                    configType:     'eslintrc',
                                    useEslintrc:    false,
                                },
                            );
                        },
                    );

                    it
                    (
                        'with a relative path',
                        async () =>
                        {
                            await testConfig
                            (
                                {
                                    [ESLINT_PKG]:   eslintPkg,
                                    baseConfig:     { extends: './config/eslintrc-config.js' },
                                    configType:     'eslintrc',
                                    cwd:            __dirname,
                                    useEslintrc:    false,
                                },
                            );
                        },
                    );

                    it
                    (
                        'with a package',
                        async () =>
                        {
                            await testConfig
                            (
                                {
                                    [ESLINT_PKG]:   eslintPkg,
                                    baseConfig:     { extends: '~shareable/eslintrc-config' },
                                    configType:     'eslintrc',
                                    useEslintrc:    false,
                                },
                            );
                        },
                    );
                },
            );

            describe
            (
                '"useEslintrc" option',
                () =>
                {
                    it
                    (
                        'when true, should consider a configuration file',
                        async () =>
                        {
                            const file = createVinylFile('semi/file.js', '$()');
                            await finishStream
                            (
                                gulpESLintNew
                                (
                                    {
                                        [ESLINT_PKG]:   eslintPkg,
                                        configType:     'eslintrc',
                                        useEslintrc:    true,
                                    },
                                )
                                .end(file),
                            );
                            assert.equal(file.eslint.filePath, file.path);
                            assert(Array.isArray(file.eslint.messages));
                            assert.equal(file.eslint.messages.length, 1);
                            const [message] = file.eslint.messages;
                            assert.equal(typeof message.message, 'string');
                            assert.equal(typeof message.line, 'number');
                            assert.equal(typeof message.column, 'number');
                            assert.equal(message.ruleId, 'semi');
                            assert.equal(message.severity, 2);
                            assert.equal(file.eslint.errorCount, 1);
                            assert.equal(file.eslint.warningCount, 0);
                            assert.equal(file.eslint.fixableErrorCount, 1);
                            assert.equal(file.eslint.fixableWarningCount, 0);
                            assert.equal(file.eslint.fatalErrorCount, 0);
                        },
                    );

                    it
                    (
                        'when false, should ignore a configuration file',
                        async () =>
                        {
                            const file = createVinylFile('semi/file.js', '$()');
                            await finishStream
                            (
                                gulpESLintNew
                                (
                                    {
                                        [ESLINT_PKG]:   eslintPkg,
                                        configType:     'eslintrc',
                                        useEslintrc:    false,
                                    },
                                )
                                .end(file),
                            );
                            assert.equal(file.eslint.filePath, file.path);
                            assert(isEmptyArray(file.eslint.messages));
                        },
                    );
                },
            );

            it
            (
                'should emit an error when it fails to load a plugin',
                async () =>
                {
                    const pluginName = 'this-is-unknown-plugin';
                    let emittedError;
                    await assert.rejects
                    (
                        finishStream
                        (
                            gulpESLintNew
                            (
                                {
                                    [ESLINT_PKG]:       eslintPkg,
                                    configType:         'eslintrc',
                                    overrideConfig:     { plugins: [pluginName] },
                                    useEslintrc:        false,
                                },
                            )
                            .on
                            (
                                'error',
                                error =>
                                {
                                    emittedError = error;
                                },
                            )
                            .end(createVinylFile('file.js', '')),
                        ),
                    );
                    assert.equal(emittedError.plugin, 'gulp-eslint-new');
                    assert.equal(emittedError.name, 'Error');
                    assert.equal(emittedError.code, 'MODULE_NOT_FOUND');
                    // Remove stack trace from error message as it's machine-dependent.
                    const message = emittedError.message.replace(/\n.*$/s, '');
                    assert.equal
                    (
                        message,
                        `Failed to load plugin '${
                        pluginName
                        }' declared in 'CLIOptions': Cannot find module 'eslint-plugin-${
                        pluginName
                        }'`,
                    );
                },
            );
        }

        function testFlatLinting(eslintPkg)
        {
            const IGNORED_MESSAGE =
            'File ignored because it is matched by a global ignore pattern or because no ' +
            'matching configuration was supplied. A file matched by a global ignore pattern can ' +
            'be unignored by setting the "ignore" option to false.';

            it
            (
                'should ignore files by path',
                async () =>
                {
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        cwd:                resolve('__CWD__'),
                        overrideConfigFile: true,
                        warnIgnored:        true,
                    };
                    const dataList =
                    [
                        {
                            filePath:           '.git/file1.js',
                            expectedMessage:    IGNORED_MESSAGE,
                        },
                        {
                            filePath: 'node_modules/file2.js',
                            expectedMessage:
                            'File ignored by default because it is located under the ' +
                            'node_modules directory. Use ignore pattern "!**/node_modules/**" to ' +
                            'override.',
                        },
                        {
                            filePath:           'node_modules_bak/file3',
                            expectedMessage:    IGNORED_MESSAGE,
                        },
                        {
                            filePath:           '../file4.js',
                            expectedMessage:    'File ignored because outside of base path.',
                        },
                        {
                            filePath:           'file5.ts',
                            expectedMessage:    IGNORED_MESSAGE,
                        },
                        {
                            filePath:           '..dir/file6.ts',
                            expectedMessage:    IGNORED_MESSAGE,
                        },
                    ];
                    await testIgnoreByPath(options, dataList);
                },
            );

            it
            (
                'should resolve the base path from the location of the config file',
                async () =>
                {
                    const { createESLint } =
                    organizeOptions({ [ESLINT_PKG]: eslintPkg, configType: 'flat' });
                    const ESLint = createESLint();
                    const hasFindConfigFile =
                    typeof ESLint.prototype.findConfigFile === 'function';
                    const options =
                    {
                        [ESLINT_PKG]:   eslintPkg,
                        configType:     'flat',
                        cwd:            join(__dirname, 'fixtures/base-path/cwd'),
                        warnIgnored:    true,
                    };
                    const file =
                    createVinylFile(join(__dirname, 'fixtures/base-path/ignored/file.js'), '');
                    await finishStream(gulpESLintNew(options).end(file));
                    const expectedMessage =
                    hasFindConfigFile ?
                    IGNORED_MESSAGE :
                    'File ignored because outside of base path.';
                    assert.equal(file.eslint.messages.length, 1);
                    assert.equal(file.eslint.messages[0].message, expectedMessage);
                },
            );

            it
            (
                'should use the current directory as base path if a config file is specified',
                async () =>
                {
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        configType:         'flat',
                        cwd:                join(__dirname, 'fixtures/base-path/cwd'),
                        overrideConfigFile: join(__dirname, 'fixtures/base-path/eslint.config.js'),
                        warnIgnored:        true,
                    };
                    const file =
                    createVinylFile(join(__dirname, 'fixtures/base-path/ignored/file.js'), '');
                    await finishStream(gulpESLintNew(options).end(file));
                    assert.equal(file.eslint.messages.length, 1);
                    assert.equal
                    (
                        file.eslint.messages[0].message,
                        'File ignored because outside of base path.',
                    );
                },
            );

            it
            (
                'should unignore a file',
                async () =>
                {
                    const file = createVinylFile('project/node_modules/dependency/index.js', '');
                    await finishStream
                    (
                        gulpESLintNew
                        (
                            {
                                [ESLINT_PKG]:       eslintPkg,
                                configType:         'flat',
                                overrideConfig:     { ignores: ['!**/node_modules/**'] },
                                overrideConfigFile: true,
                            },
                        )
                        .end(file),
                    );
                    assert(file.eslint);
                },
            );
        }

        function testNewV9xFeatures(eslintPkg)
        {
            it
            (
                '"overrideConfigFile" should work with a TypeScript config file',
                async () =>
                {
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        overrideConfigFile: join(__dirname, 'config/ts-config.ts'),
                    };
                    await testConfig(options);
                },
            );

            it
            (
                '"reportUnusedInlineConfigs" linter option should be considered',
                async () =>
                {
                    const file = createVinylFile('file.js', '/* eslint no-var: off */');
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        baseConfig:
                        { linterOptions: { reportUnusedInlineConfigs: 'error' } },
                        overrideConfigFile: true,
                    };
                    await finishStream(gulpESLintNew(options).end(file));
                    assert.equal(file.eslint.filePath, file.path);
                    assert(Array.isArray(file.eslint.messages));
                    assert.equal(file.eslint.messages.length, 1);
                    const [message] = file.eslint.messages;
                    assert.equal
                    (
                        message.message,
                        'Unused inline config (\'no-var\' is not enabled so can\'t be turned ' +
                        'off).',
                    );
                    assert.equal(message.line, 1);
                    assert.equal(message.column, 1);
                    assert.equal(message.ruleId, null);
                    assert.equal(message.severity, 2);
                },
            );
        }

        function testReportUnusedDisableDirectivesLinting(eslintPkg)
        {
            it
            (
                '"reportUnusedDisableDirectives" linter option should be considered',
                async () =>
                {
                    const file = createVinylFile('file.js', '// eslint-disable-line');
                    const options =
                    {
                        [ESLINT_PKG]:       eslintPkg,
                        baseConfig:
                        { linterOptions: { reportUnusedDisableDirectives: 'error' } },
                        configType:         'flat',
                        overrideConfigFile: true,
                    };
                    await finishStream(gulpESLintNew(options).end(file));
                    assert.equal(file.eslint.filePath, file.path);
                    assert(Array.isArray(file.eslint.messages));
                    assert.equal(file.eslint.messages.length, 1);
                    const [message] = file.eslint.messages;
                    assert.equal
                    (
                        message.message,
                        'Unused eslint-disable directive (no problems were reported).',
                    );
                    assert.equal(message.line, 1);
                    assert.equal(message.column, 1);
                    assert.equal(message.ruleId, null);
                    assert.equal(message.severity, 2);
                },
            );
        }

        let originalCwd;

        beforeEach
        (
            () =>
            {
                originalCwd = process.cwd();
                process.chdir(join(__dirname, 'fixtures'));
            },
        );

        afterEach
        (
            () =>
            {
                process.chdir(originalCwd);
                originalCwd = undefined;
            },
        );

        const it_eslint = isESLintSupported ? it : it.skip;

        it_eslint
        (
            'should accept a string argument',
            async () =>
            {
                const file = createVinylFile('file.js', '$()');
                await finishStream(gulpESLintNew('semi/.eslintrc.js').end(file));
                assert.equal(file.eslint.filePath, file.path);
                assert(Array.isArray(file.eslint.messages));
                assert.equal(file.eslint.messages.length, 1);
                const [message] = file.eslint.messages;
                assert.equal(typeof message.message, 'string');
                assert.equal(typeof message.line, 'number');
                assert.equal(typeof message.column, 'number');
                assert.equal(message.ruleId, 'semi');
                assert.equal(message.severity, 2);
                assert.equal(file.eslint.errorCount, 1);
                assert.equal(file.eslint.warningCount, 0);
                assert.equal(file.eslint.fixableErrorCount, 1);
                assert.equal(file.eslint.fixableWarningCount, 0);
                assert.equal(file.eslint.fatalErrorCount, 0);
                assert.equal(file._eslintInfo.eslint.constructor.name, 'ESLint');
            },
        );

        it_eslint
        (
            'should ignore files with null content',
            async () =>
            {
                const file = createVinylDirectory();
                await finishStream(gulpESLintNew().end(file));
                assert.equal(file.eslint, undefined);
            },
        );

        it_eslint
        (
            'should not copy ESLint information to a cloned file',
            async () =>
            {
                const file = createVinylFile('file.js', '');
                await finishStream(gulpESLintNew().end(file));
                assert(file.eslint);
                assert(file._eslintInfo);
                assert(!Object.prototype.propertyIsEnumerable.call(file, '_eslintInfo'));
                const clonedFile = file.clone();
                assert.deepEqual(clonedFile.eslint, file.eslint);
                assert(!('_eslintInfo' in clonedFile));
            },
        );

        it_eslint
        (
            'should emit an error when it takes a stream content',
            async () =>
            {
                const file =
                new VinylFile({ path: resolve('stream.js'), contents: Readable.from([]) });
                await assert.rejects
                (
                    finishStream(gulpESLintNew().end(file)),
                    {
                        fileName:   file.path,
                        message:
                        'gulp-eslint-new doesn\'t support Vinyl files with Stream contents.',
                        plugin:     'gulp-eslint-new',
                    },
                );
            },
        );

        describe
        (
            'with ESLint 8.0',
            () =>
            {
                testCommonLinting('eslint-8.0', true);
                testEslintrcLinting('eslint-8.0');

                it
                (
                    'should throw an error with "configType" "flat"',
                    () =>
                    {
                        const options = { [ESLINT_PKG]: 'eslint-8.0', configType: 'flat' };
                        assert.throws
                        (
                            () => gulpESLintNew(options),
                            { message: /\bdoes not support flat config\b/ },
                        );
                    },
                );
            },
        );

        describe
        (
            'with ESLint 8.x',
            () =>
            {
                testCommonLinting('eslint-8.x', true);
                testEslintrcLinting('eslint-8.x');
            },
        );

        describe
        (
            'with FlatESLint 8.21',
            () =>
            {
                testCommonLinting('eslint-8.21', false);
                testFlatLinting('eslint-8.21');
            },
        );

        describe
        (
            'with FlatESLint 8.x',
            () =>
            {
                testCommonLinting('eslint-8.x', false);
                testFlatLinting('eslint-8.x');
                testReportUnusedDisableDirectivesLinting('eslint-8.x');
            },
        );

        const describe_v9 = isESLint9Supported ? describe : describe.skip;

        describe_v9
        (
            'with ESLint 9.0',
            () =>
            {
                testCommonLinting('eslint-9.0', false);
                testFlatLinting('eslint-9.0');
                testReportUnusedDisableDirectivesLinting('eslint-9.0');
            },
        );

        describe_v9
        (
            'with LegacyESLint 9.0',
            () =>
            {
                testCommonLinting('eslint-9.0', true);
                testEslintrcLinting('eslint-9.0');
            },
        );

        describe_v9
        (
            'with ESLint 9.x',
            () =>
            {
                testCommonLinting('eslint-9.x', false);
                testFlatLinting('eslint-9.x');
                testReportUnusedDisableDirectivesLinting('eslint-9.x');
                testNewV9xFeatures('eslint-9.x');
            },
        );

        describe_v9
        (
            'with LegacyESLint 9.x',
            () =>
            {
                testCommonLinting('eslint-9.x', true);
                testEslintrcLinting('eslint-9.x');
            },
        );

        const describe_v10 = isESLint10Supported ? describe : describe.skip;

        describe_v10
        (
            'with ESLint 10.0',
            () =>
            {
                testCommonLinting('eslint-10.0', false);
                testFlatLinting('eslint-10.0');
                testReportUnusedDisableDirectivesLinting('eslint-10.0');
                testNewV9xFeatures('eslint-10.0');

                it
                (
                    'should throw an error with "configType" "eslintrc"',
                    () =>
                    {
                        const options = { [ESLINT_PKG]: 'eslint-10.0', configType: 'eslintrc' };
                        assert.throws
                        (
                            () => gulpESLintNew(options),
                            { message: /\bdoes not support eslintrc config\b/ },
                        );
                    },
                );
            },
        );

        describe_v10
        (
            'with ESLint 10.x',
            () =>
            {
                testCommonLinting('eslint-10.x', false);
                testFlatLinting('eslint-10.x');
                testReportUnusedDisableDirectivesLinting('eslint-10.x');
                testNewV9xFeatures('eslint-10.x');

                it
                (
                    'suppressions should work',
                    async () =>
                    {
                        const file = createVinylFile('file.js', 'var foo = bar');
                        const options =
                        {
                            [ESLINT_PKG]:           'eslint-10.x',
                            applySuppressions:      true,
                            baseConfig:
                            { rules: { 'no-undef': 'error', 'no-var': 'warn' } },
                            overrideConfigFile:     true,
                            suppressionsLocation:   'eslint-suppressions.json',
                        };
                        await finishStream(gulpESLintNew(options).end(file));
                        assert.equal(file.eslint.filePath, file.path);

                        assert(Array.isArray(file.eslint.messages));
                        assert.equal(file.eslint.messages.length, 1);
                        const [message] = file.eslint.messages;
                        assert.equal(message.ruleId, 'no-var');
                        assert.equal(message.severity, 1);

                        assert(Array.isArray(file.eslint.suppressedMessages));
                        assert.equal(file.eslint.suppressedMessages.length, 1);
                        const [suppressedMessage] = file.eslint.suppressedMessages;
                        assert.equal(suppressedMessage.ruleId, 'no-undef');
                        assert.equal(suppressedMessage.severity, 2);
                    },
                );
            },
        );
    },
);
