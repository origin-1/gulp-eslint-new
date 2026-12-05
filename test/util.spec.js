'use strict';

const util                  = require('#util');

const { createVinylFile, finishStream, isESLint9Supported, isESLint10Supported, noop } =
require('./test-util');

const { strict: assert }    = require('assert');
// eslint-disable-next-line n/no-deprecated-api
const { Domain }            = require('domain');
const PluginError           = require('plugin-error');
const { satisfies }         = require('semver');
const { Writable }          = require('stream');

describe
(
    'utility functions',
    () =>
    {
        describe
        (
            'compareResultsByFilePath',
            () =>
            {
                it
                (
                    'should return 1 if the first path goes after the second one',
                    () =>
                    {
                        assert.equal
                        (
                            util.compareResultsByFilePath
                            (
                                { filePath: '/a/b/file.js' },
                                { filePath: '/a/b/FILE.js' },
                            ),
                            1,
                        );
                    },
                );

                it
                (
                    'should return -1 if the first path goes before the second one',
                    () =>
                    {
                        assert.equal
                        (util.compareResultsByFilePath({ filePath: 'C:' }, { filePath: 'D:' }), -1);
                    },
                );

                it
                (
                    'should return 0 if both paths are equal',
                    () =>
                    {
                        assert.equal
                        (util.compareResultsByFilePath({ filePath: '' }, { filePath: '' }), 0);
                    },
                );
            },
        );

        describe
        (
            'createIgnoreResult',
            () =>
            {
                it
                (
                    'should include suppressedMessages in the result',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('.hidden.js', process.cwd(), { name: 'ESLint', version: '8.8.0' });
                        assert('suppressedMessages' in result);
                    },
                );

                it
                (
                    'should not include suppressedMessages in the result',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('.hidden.js', process.cwd(), { name: 'ESLint', version: '8.7.0' });
                        assert(!('suppressedMessages' in result));
                    },
                );

                it
                (
                    'should include usedDeprecatedRules in the result',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('.hidden.js', process.cwd(), { name: 'ESLint', version: '8.0.0' });
                        assert.deepEqual(result.usedDeprecatedRules, []);
                    },
                );

                it
                (
                    'should include nodeType in the message in ESLint 8.41 to 9',
                    () =>
                    {
                        for (const version of ['8.41.0', '9.39.5'])
                        {
                            const result =
                            util.createIgnoreResult
                            ('.hidden.js', process.cwd(), { name: 'ESLint', version });
                            const [message] = result.messages;
                            assert('nodeType' in message, version);
                            assert.equal(message.nodeType, null, version);
                        }
                    },
                );

                it
                (
                    'should not include nodeType in the message in ESLint before 8.41 or in ' +
                    'ESLint 10',
                    () =>
                    {
                        for (const version of ['8.40.0', '10.0.0'])
                        {
                            const result =
                            util.createIgnoreResult
                            ('.hidden.js', process.cwd(), { name: 'ESLint', version });
                            assert(!('nodeType' in result.messages[0]), version);
                        }
                    },
                );

                it
                (
                    'should treat a file name starting with two dots as hidden in eslintrc mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('..hidden.js', process.cwd(), { name: 'ESLint', version: '8.57.1' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        );
                    },
                );

                it
                (
                    'should not treat a parent directory reference as hidden in eslintrc mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('../file.js', process.cwd(), { name: 'ESLint', version: '8.57.1' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored because of a matching ignore pattern. Set "ignore" ' +
                            'option to false to override.',
                        );
                    },
                );

                it
                (
                    'should not treat a ".eslintrc.*" file as hidden in eslintrc mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('sub/.eslintrc.yml', process.cwd(), { name: 'ESLint', version: '8.57.1' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored because of a matching ignore pattern. Set "ignore" ' +
                            'option to false to override.',
                        );
                    },
                );

                it
                (
                    'should treat a ".eslintrc.*" file in a hidden directory as hidden in ' +
                    'eslintrc mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('.dir/.eslintrc.js', process.cwd(), { name: 'ESLint', version: '8.57.1' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        );
                    },
                );

                it
                (
                    'should treat a file named ".eslintrc" as hidden in eslintrc mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('.eslintrc', process.cwd(), { name: 'ESLint', version: '8.57.1' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored by default. Use a negated ignore pattern (like ' +
                            '"!<relative/path/to/filename>") to override.',
                        );
                    },
                );

                it
                (
                    'should not treat a file name starting with two dots as external in flat mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('..file.js', process.cwd(), { name: 'ESLint', version: '9.0.0' });
                        assert.equal
                        (
                            result.messages[0].message,
                            'File ignored because it is matched by a global ignore pattern or ' +
                            'because no matching configuration was supplied. A file matched by ' +
                            'a global ignore pattern can be unignored by setting the "ignore" ' +
                            'option to false.',
                        );
                    },
                );

                it
                (
                    'should treat a file in a parent directory as external in flat mode',
                    () =>
                    {
                        const result =
                        util.createIgnoreResult
                        ('../file.js', process.cwd(), { name: 'ESLint', version: '9.0.0' });
                        assert.equal
                        (result.messages[0].message, 'File ignored because outside of base path.');
                    },
                );

                it
                (
                    'should treat a file on a different Windows drive as external in flat mode',
                    () =>
                    {
                        const filePath = 'D:\\node_modules\\file.js';
                        const result =
                        util.createIgnoreResult
                        (
                            filePath,
                            'C:\\dir',
                            { name: 'ESLint', version: '9.0.0' },
                            require('path').win32,
                        );
                        assert.equal
                        (result.messages[0].message, 'File ignored because outside of base path.');
                    },
                );
            },
        );

        describe
        (
            'createPluginError',
            () =>
            {
                it
                (
                    'should return an object with prototype `PluginError.prototype`',
                    () =>
                    {
                        const errors =
                        [
                            undefined,
                            null,
                            false,
                            true,
                            0,
                            42,
                            BigInt(42),
                            '',
                            'foo',
                            Symbol('foo'),
                            { },
                            { message: 'foo' },
                            { __proto__: null, message: 'foo' },
                            ['foo'],
                            noop,
                            Error('foo'),
                            TypeError('foo'),
                            new PluginError('foo', 'bar'),
                            new class extends PluginError { }('foo', 'bar'),
                        ];
                        for (const error of errors)
                        {
                            const pluginError = util.createPluginError(error);
                            assert.equal(Object.getPrototypeOf(pluginError), PluginError.prototype);
                        }
                    },
                );

                it
                (
                    'should provide a consistent string representation',
                    done =>
                    {
                        const pluginError = util.createPluginError({ message: 'FOOBAR' });
                        const stream = new Writable({ final: done => done(pluginError) }).end();
                        const domain = new Domain();
                        const expected =
                        '\x1b[31mError\x1b[39m in plugin "\x1b[36mgulp-eslint-new\x1b[39m"\n' +
                        'Message:\n' +
                        '    FOOBAR';
                        domain.on
                        (
                            'error',
                            error =>
                            {
                                assert.equal(error.domainEmitter, stream);
                                const actual = String(error);
                                assert.equal(actual, expected);
                                done();
                            },
                        )
                        .add(stream);
                    },
                );

                it
                (
                    'should not fail if an error has no message',
                    () =>
                    {
                        const error = Error();
                        const pluginError = util.createPluginError(error);
                        assert.equal(pluginError.message, 'Unknown Error');
                        assert.equal(pluginError.stack, error.stack);
                        assert.equal(pluginError.showStack, true);
                    },
                );

                it
                (
                    'should not fail if an error object has no message',
                    () =>
                    {
                        const pluginError = util.createPluginError({ fileName: 'foo.js' });
                        assert.equal(pluginError.message, 'Unknown Error');
                        assert.equal(pluginError.fileName, 'foo.js');
                        assert.equal(pluginError.showStack, false);
                        assert(!('stack' in pluginError));
                    },
                );

                it
                (
                    'should not fail if an error is a falsy value',
                    () =>
                    {
                        for (const error of [undefined, null, '', 0, false])
                        {
                            const pluginError = util.createPluginError(error);
                            assert.equal(pluginError.message, 'Unknown Error');
                            assert.equal(pluginError.showStack, false);
                            assert(!('stack' in pluginError));
                        }
                    },
                );

                it
                (
                    'should show the stack trace only for Error objects',
                    () =>
                    {
                        const error = TypeError('foo');
                        error.code = 'E_FOO';
                        {
                            const pluginError = util.createPluginError(error);
                            assert.equal(pluginError.name, 'TypeError');
                            assert.equal(pluginError.message, 'foo');
                            assert.equal(pluginError.code, 'E_FOO');
                            assert.equal(pluginError.stack, error.stack);
                            assert.equal(pluginError.showStack, true);
                        }
                        {
                            const pluginError = util.createPluginError({ message: 'foo' });
                            assert.equal(pluginError.showStack, false);
                        }
                        {
                            const pluginError = util.createPluginError('foo');
                            assert.equal(pluginError.showStack, false);
                        }
                        {
                            // A plain object can still request a stack trace explicitly.
                            const pluginError =
                            util.createPluginError({ message: 'foo', showStack: true });
                            assert.equal(pluginError.showStack, true);
                        }
                    },
                );

                it
                (
                    'should set the plugin name',
                    () =>
                    {
                        {
                            const error = Error('foo');
                            error.plugin = 'bar';
                            const pluginError = util.createPluginError(error);
                            assert.equal(pluginError.plugin, 'bar');
                            assert.equal(pluginError.message, 'foo');
                        }
                        {
                            const pluginError =
                            util.createPluginError({ message: 'foo', plugin: 'bar' });
                            assert.equal(pluginError.plugin, 'bar');
                        }
                        {
                            const pluginError = util.createPluginError(Error('foo'));
                            assert.equal(pluginError.plugin, 'gulp-eslint-new');
                        }
                    },
                );

                it
                (
                    'should preserve `showStack`',
                    () =>
                    {
                        const error = Error('foo');
                        error.showStack = false;
                        const pluginError = util.createPluginError(error);
                        assert.equal(pluginError.message, 'foo');
                        assert.equal(pluginError.showStack, false);
                    },
                );

                it
                (
                    'should not fail if the `name` accessor of an error rejects other objects',
                    () =>
                    {
                        // Like the `name` getter of a `DOMException`, this getter throws when it is
                        // not called on the original error.
                        const error = Error('foo');
                        const prototype =
                        {
                            __proto__: Error.prototype,
                            get name()
                            {
                                if (this !== error)
                                    throw TypeError('Illegal invocation');
                                return 'FooError';
                            },
                        };
                        Object.setPrototypeOf(error, prototype);
                        const pluginError = util.createPluginError(error);
                        assert.equal(pluginError.name, 'FooError');
                        assert.equal(pluginError.message, 'foo');
                        assert.equal(pluginError.stack, error.stack);
                        assert.equal(pluginError.showStack, true);
                    },
                );
            },
        );

        describe
        (
            'createTransform',
            () =>
            {
                it
                (
                    'should handle files in a stream',
                    async () =>
                    {
                        let actualFile;
                        let finishCalled = false;
                        const expectedFile = createVinylFile('invalid.js', 'x = 1;');
                        await finishStream
                        (
                            util
                            .createTransform
                            (
                                file =>
                                {
                                    actualFile = file;
                                },
                            )
                            .on
                            (
                                'data',
                                file =>
                                {
                                    assert.equal(file, expectedFile);
                                    actualFile = file;
                                },
                            )
                            .on
                            (
                                'finish',
                                () =>
                                {
                                    assert(actualFile);
                                    finishCalled = true;
                                },
                            )
                            .end(expectedFile),
                        );
                        assert(finishCalled);
                    },
                );

                it
                (
                    'should flush when stream is ending',
                    async () =>
                    {
                        let count = 0;
                        let finalCount = 0;
                        let finishCalled = false;
                        const files =
                        [
                            createVinylFile('invalid.js', 'x = 1;'),
                            createVinylFile('undeclared.js', 'x = 0;'),
                        ];
                        const testStream =
                        util
                        .createTransform
                        (
                            file =>
                            {
                                assert(files.includes(file));
                                count += 1;
                            },
                            () =>
                            {
                                assert.equal(count, files.length);
                                finalCount = count;
                            },
                        )
                        .on
                        (
                            'finish',
                            () =>
                            {
                                assert.equal(finalCount, files.length);
                                finishCalled = true;
                            },
                        );
                        files.forEach(file => testStream.write(file));
                        testStream.end();
                        await finishStream(testStream);
                        assert(finishCalled);
                    },
                );

                it
                (
                    'should catch errors in an asynchronous file handler',
                    done =>
                    {
                        util
                        .createTransform
                        (
                            () =>
                            new Promise
                            (
                                (_, reject) =>
                                {
                                    setImmediate(() => reject('foo'));
                                },
                            ),
                        )
                        .on
                        (
                            'error',
                            error =>
                            {
                                assert(error.message, 'foo');
                                assert(error.plugin, 'gulp-eslint-new');
                                done();
                            },
                        )
                        .end(createVinylFile('file.js', ''));
                    },
                );

                it
                (
                    'should catch errors in an asynchronous flush handler',
                    done =>
                    {
                        util
                        .createTransform
                        (
                            noop,
                            () =>
                            new Promise
                            (
                                (_, reject) =>
                                {
                                    setImmediate(() => reject('foo'));
                                },
                            ),
                        )
                        .on
                        (
                            'error',
                            error =>
                            {
                                assert(error.message, 'foo');
                                assert(error.plugin, 'gulp-eslint-new');
                                done();
                            },
                        )
                        .end(createVinylFile('file.js', ''));
                    },
                );

                it
                (
                    'should catch errors without a message in a file handler',
                    done =>
                    {
                        util
                        .createTransform
                        (
                            () =>
                            {
                                throw Error();
                            },
                        )
                        .on
                        (
                            'error',
                            error =>
                            {
                                assert.equal(error.message, 'Unknown Error');
                                assert.equal(error.plugin, 'gulp-eslint-new');
                                done();
                            },
                        )
                        .end(createVinylFile('file.js', ''));
                    },
                );
            },
        );

        describe
        (
            'filterResult',
            () =>
            {
                const result =
                {
                    messages:
                    [
                        {
                            ruleId:     'error',
                            message:    'This is an error.',
                            severity:   2,
                        },
                        {
                            ruleId:     'warning',
                            message:    'This is a warning.',
                            severity:   1,
                        },
                        {
                            ruleId:     'fixable error',
                            message:    'This is a fixable error.',
                            severity:   2,
                            fix:        { },
                        },
                        {
                            ruleId:     'fixable warning',
                            message:    'This is a fixable warning.',
                            severity:   1,
                            fix:        { },
                        },
                        {
                            ruleId:     'fatal error',
                            message:    'This is a fatal error.',
                            fatal:      true,
                            severity:   2,
                        },
                    ],
                    errorCount:         3,
                    warningCount:       2,
                    fatalErrorCount:    1,
                    foobar:             42,
                };

                it
                (
                    'should remove error messages',
                    () =>
                    {
                        const quietResult = util.filterResult(result, util.isWarningMessage);
                        assert(Array.isArray(quietResult.messages));
                        assert.equal(quietResult.messages.length, 2);
                        assert.equal(quietResult.errorCount, 0);
                        assert.equal(quietResult.warningCount, 2);
                        assert.equal(quietResult.fixableErrorCount, 0);
                        assert.equal(quietResult.fixableWarningCount, 1);
                        assert.equal(quietResult.fatalErrorCount, 0);
                        assert.equal(quietResult.foobar, 42);
                    },
                );

                it
                (
                    'should remove warning messages',
                    () =>
                    {
                        const quietResult = util.filterResult(result, util.isErrorMessage);
                        assert(Array.isArray(quietResult.messages));
                        assert.equal(quietResult.messages.length, 3);
                        assert.equal(quietResult.errorCount, 3);
                        assert.equal(quietResult.warningCount, 0);
                        assert.equal(quietResult.fixableErrorCount, 1);
                        assert.equal(quietResult.fixableWarningCount, 0);
                        assert.equal(quietResult.fatalErrorCount, 1);
                        assert.equal(quietResult.foobar, 42);
                    },
                );

                it
                (
                    'should call the filter with a message as the only argument',
                    () =>
                    {
                        const filterArgs = [];
                        const filter =
                        (...args) =>
                        {
                            filterArgs.push(args);
                            return true;
                        };
                        util.filterResult(result, filter);
                        assert.deepEqual(filterArgs, result.messages.map(message => [message]));
                    },
                );

                it
                (
                    'should filter suppressed messages',
                    () =>
                    {
                        const suppressions = [{ kind: 'directive', justification: '' }];
                        const resultWithSuppressedMessages =
                        {
                            ...result,
                            suppressedMessages:
                            [
                                {
                                    ruleId:     'suppressed error',
                                    message:    'This is a suppressed error.',
                                    severity:   2,
                                    suppressions,
                                },
                                {
                                    ruleId:     'suppressed warning',
                                    message:    'This is a suppressed warning.',
                                    severity:   1,
                                    suppressions,
                                },
                            ],
                        };
                        const quietResult =
                        util.filterResult(resultWithSuppressedMessages, util.isErrorMessage);
                        assert(Array.isArray(quietResult.suppressedMessages));
                        assert.equal(quietResult.suppressedMessages.length, 1);
                        assert.equal
                        (quietResult.suppressedMessages[0].ruleId, 'suppressed error');
                        // Suppressed messages do not contribute to the counts.
                        assert.equal(quietResult.messages.length, 3);
                        assert.equal(quietResult.errorCount, 3);
                        assert.equal(quietResult.warningCount, 0);
                        assert.equal(quietResult.fixableErrorCount, 1);
                        assert.equal(quietResult.fixableWarningCount, 0);
                        assert.equal(quietResult.fatalErrorCount, 1);
                    },
                );

                it
                (
                    'should not add suppressed messages to a result without them',
                    () =>
                    {
                        const quietResult = util.filterResult(result, util.isErrorMessage);
                        assert(!('suppressedMessages' in quietResult));
                    },
                );
            },
        );

        describe
        (
            'getBaseDir',
            () =>
            {
                const FLAT_CONSTRUCTOR = { name: 'ESLint', version: '9.0.0' };

                it
                (
                    'should return the directory of the config file in flat mode',
                    async () =>
                    {
                        let actualFilePath;
                        const eslint =
                        {
                            constructor: FLAT_CONSTRUCTOR,
                            findConfigFile:
                            filePath =>
                            {
                                actualFilePath = filePath;
                                return Promise.resolve('/base/eslint.config.js');
                            },
                        };
                        const baseDir =
                        await util.getBaseDir({ cwd: '/cwd', eslint }, '/base/dir/file.js');
                        assert.equal(baseDir, '/base');
                        assert.equal(actualFilePath, '/base/dir/file.js');
                    },
                );

                it
                (
                    'should return the current directory if a config file is specified',
                    async () =>
                    {
                        const eslint =
                        {
                            constructor:    FLAT_CONSTRUCTOR,
                            findConfigFile: () => Promise.resolve('/base/eslint.config.js'),
                        };
                        for (const overrideConfigFile of ['eslint.config.js', true])
                        {
                            const baseDir =
                            await util.getBaseDir
                            ({ cwd: '/cwd', eslint, overrideConfigFile }, '/base/dir/file.js');
                            assert.equal(baseDir, '/cwd');
                        }
                    },
                );

                it
                (
                    'should return the current directory if no config file is found',
                    async () =>
                    {
                        const eslint =
                        {
                            constructor:    FLAT_CONSTRUCTOR,
                            findConfigFile: () => Promise.resolve(),
                        };
                        const baseDir =
                        await util.getBaseDir({ cwd: '/cwd', eslint }, '/base/dir/file.js');
                        assert.equal(baseDir, '/cwd');
                    },
                );

                it
                (
                    'should return the current directory if "findConfigFile" is not available',
                    async () =>
                    {
                        const eslint = { constructor: FLAT_CONSTRUCTOR };
                        const baseDir =
                        await util.getBaseDir({ cwd: '/cwd', eslint }, '/base/dir/file.js');
                        assert.equal(baseDir, '/cwd');
                    },
                );

                it
                (
                    'should return the current directory in eslintrc mode',
                    async () =>
                    {
                        const eslint =
                        {
                            constructor:    { name: 'ESLint', version: '8.57.1' },
                            findConfigFile: () => Promise.resolve('/base/eslint.config.js'),
                        };
                        const baseDir =
                        await util.getBaseDir({ cwd: '/cwd', eslint }, '/base/dir/file.js');
                        assert.equal(baseDir, '/cwd');
                    },
                );
            },
        );

        describe
        (
            'hasColors',
            () =>
            {
                it
                (
                    'should return false if the flag "--no-color" is specified',
                    () =>
                    {
                        const process =
                        { argv: ['--color', '--no-color'], stdout: { hasColors: () => true } };
                        assert.equal(util.hasColors(process), false);
                    },
                );

                it
                (
                    'should return true if the flag "--color" is specified',
                    () =>
                    {
                        const process = { argv: ['--color'], stdout: { hasColors: () => false } };
                        assert.equal(util.hasColors(process), true);
                    },
                );

                it
                (
                    'should return false if the standard output stream is not a TTY',
                    () =>
                    {
                        const process = { argv: [], stdout: { } };
                        assert.equal(util.hasColors(process), false);
                    },
                );

                it
                (
                    'should return the color support of the standard output stream',
                    () =>
                    {
                        for (const expected of [false, true])
                        {
                            const process = { argv: [], stdout: { hasColors: () => expected } };
                            assert.equal(util.hasColors(process), expected);
                        }
                    },
                );

                it
                (
                    'should default to the current process',
                    () =>
                    {
                        assert.equal(typeof util.hasColors(), 'boolean');
                    },
                );
            },
        );

        describe
        (
            'resolveFormatter',
            () =>
            {
                function testResolveFormatter(requireESLint)
                {
                    let ESLint;
                    let useEslintrcConfig;

                    before
                    (
                        () =>
                        {
                            ESLint = requireESLint();
                            useEslintrcConfig = util.isEslintrcESLintConstructor(ESLint);
                        },
                    );

                    const testResults =
                    [
                        {
                            filePath:               'foo',
                            messages:               [{ column: 99, line: 42, message: 'bar' }],
                            suppressedMessages:     [],
                            errorCount:             1,
                            warningCount:           0,
                            fixableErrorCount:      1,
                            fixableWarningCount:    0,
                            fatalErrorCount:        0,
                        },
                    ];

                    it
                    (
                        'should default to the modified "stylish" formatter',
                        async () =>
                        {
                            const eslintInfo = { eslint: new ESLint() };
                            const formatter = await util.resolveFormatter(eslintInfo);
                            const text = await formatter.format(testResults);
                            const cleanText = text.replace(/\x1b\[\d+m/g, '');
                            const { version } = require('gulp-eslint-new/package.json');
                            const url =
                            `https://www.npmjs.com/package/gulp-eslint-new/v/${version}#autofix`;
                            assert.equal
                            (
                                cleanText,
                                '\nfoo\n  42:99  warning  bar\n\n' +
                                '✖ 1 problem (1 error, 0 warnings)\n' +
                                `  1 error and 0 warnings potentially fixable - see ${url}\n`,
                            );
                        },
                    );

                    it
                    (
                        'should resolve a predefined formatter',
                        async () =>
                        {
                            const eslintInfo = { eslint: new ESLint() };
                            const formatter = await util.resolveFormatter(eslintInfo, 'json');
                            const json = await formatter.format(testResults);
                            assert.deepEqual(JSON.parse(json), testResults);
                        },
                    );

                    it
                    (
                        'should resolve a custom formatter by path',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                cwd:                __dirname,
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                useEslintrc:        false,
                            } :
                            {
                                cwd:                __dirname,
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                overrideConfigFile: true,
                            };
                            const eslint = new ESLint(options);
                            const filePath = 'file.js';
                            const expectedResults = await eslint.lintText('ok', { filePath });
                            const eslintInfo = { eslint };
                            const formatter =
                            await
                            util.resolveFormatter(eslintInfo, './formatter/custom-formatter.js');
                            const json = await formatter.format(expectedResults);
                            const { results: actualResults, context } = JSON.parse(json);
                            assert.deepEqual(actualResults, expectedResults);
                            if (satisfies(ESLint.version, useEslintrcConfig ? '>=8.4' : '>=8.23'))
                                assert.deepEqual(context.cwd, __dirname);
                        },
                    );

                    it
                    (
                        'should resolve a custom formatter by package name',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                cwd:                __dirname,
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                useEslintrc:        false,
                            } :
                            {
                                cwd:                __dirname,
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                overrideConfigFile: true,
                            };
                            const eslint = new ESLint(options);
                            const filePath = 'file.js';
                            const expectedResults = await eslint.lintText('ok', { filePath });
                            const eslintInfo = { eslint };
                            const formatter =
                            await util.resolveFormatter(eslintInfo, '~formatter');
                            const json = await formatter.format(expectedResults);
                            const { results: actualResults, context } = JSON.parse(json);
                            assert.deepEqual(actualResults, expectedResults);
                            if (satisfies(ESLint.version, useEslintrcConfig ? '>=8.4' : '>=8.23'))
                                assert.deepEqual(context.cwd, __dirname);
                        },
                    );

                    it
                    (
                        'should resolve an async custom formatter',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                cwd:            __dirname,
                                overrideConfig: { rules: { 'no-undef': 'warn' } },
                                useEslintrc:    false,
                            } :
                            {
                                cwd:                __dirname,
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                overrideConfigFile: true,
                            };
                            const eslint = new ESLint(options);
                            const filePath = 'file.js';
                            const expectedResults = await eslint.lintText('ok', { filePath });
                            const eslintInfo = { eslint };
                            const formatter =
                            await
                            util.resolveFormatter(eslintInfo, './formatter/async-formatter.js');
                            const json = await formatter.format(expectedResults);
                            const [actualResults, context] = JSON.parse(json);
                            assert.deepEqual(actualResults, expectedResults);
                            if (satisfies(ESLint.version, useEslintrcConfig ? '>=8.4' : '>=8.23'))
                                assert.deepEqual(context.cwd, __dirname);
                        },
                    );

                    it
                    (
                        'should resolve a specified formatter object',
                        async () =>
                        {
                            const eslint = new ESLint();
                            const eslintInfo = { cwd: process.cwd(), eslint };
                            const formatter = await eslint.loadFormatter();
                            const resolved = await util.resolveFormatter(eslintInfo, formatter);
                            assert.equal(resolved, formatter);
                        },
                    );

                    it
                    (
                        'should wrap a formatter function in an object',
                        async () =>
                        {
                            const options =
                            useEslintrcConfig ?
                            {
                                overrideConfig: { rules: { 'no-undef': 'warn' } },
                                useEslintrc:    false,
                            } :
                            {
                                overrideConfig:     { rules: { 'no-undef': 'warn' } },
                                overrideConfigFile: true,
                            };
                            const eslint = new ESLint(options);
                            const eslintInfo = { cwd: 'TEST CWD', eslint };
                            const expectedResults = await eslint.lintText('ok');
                            const format =
                            (actualResults, data) =>
                            {
                                assert.equal(actualResults, expectedResults);
                                assert(data.rulesMeta);
                                assert.equal(data.cwd, 'TEST CWD');
                                return 'foo';
                            };
                            await eslint.lintText('syntax error');
                            const formatter = await util.resolveFormatter(eslintInfo, format);
                            const text = await formatter.format(expectedResults);
                            assert.equal(text, 'foo');
                        },
                    );

                    it
                    (
                        'should pass results sorted by file path to a formatter function',
                        async () =>
                        {
                            const eslintInfo = { cwd: process.cwd(), eslint: new ESLint() };
                            const results =
                            ['/b/file.js', '/a/file.js', '/c.js', '/a/FILE.js', '/a/b/file.js']
                            .map(filePath => ({ filePath }));
                            let actualFilePaths;
                            const format =
                            actualResults =>
                            {
                                actualFilePaths = actualResults.map(({ filePath }) => filePath);
                                return 'foo';
                            };
                            const formatter = await util.resolveFormatter(eslintInfo, format);
                            await formatter.format(results);
                            assert.deepEqual
                            (
                                actualFilePaths,
                                ['/a/FILE.js', '/a/b/file.js', '/a/file.js', '/b/file.js', '/c.js'],
                            );
                        },
                    );

                    it
                    (
                        'should throw an error if a formatter cannot be resolved',
                        async () =>
                        {
                            const eslintInfo = { eslint: new ESLint() };
                            await assert.rejects
                            (
                                () => util.resolveFormatter(eslintInfo, '~missing-formatter'),
                                /\bThere was a problem loading formatter\b/,
                            );
                        },
                    );
                }

                describe
                (
                    'with ESLint 8.0',
                    () =>
                    {
                        testResolveFormatter(() => require('eslint-8.0').ESLint);
                    },
                );

                describe
                (
                    'with ESLint 8.x',
                    () =>
                    {
                        testResolveFormatter(() => require('eslint-8.x').ESLint);
                    },
                );

                describe
                (
                    'with FlatESLint 8.21',
                    () =>
                    {
                        testResolveFormatter
                        (() => require('eslint-8.21/use-at-your-own-risk').FlatESLint);
                    },
                );

                describe
                (
                    'with FlatESLint 8.x',
                    () =>
                    {
                        testResolveFormatter
                        (() => require('eslint-8.x/use-at-your-own-risk').FlatESLint);
                    },
                );

                const describe_v9 = isESLint9Supported ? describe : describe.skip;

                describe_v9
                (
                    'with ESLint 9.0',
                    () =>
                    {
                        testResolveFormatter(() => require('eslint-9.0').ESLint);
                    },
                );

                describe_v9
                (
                    'with LegacyESLint 9.0',
                    () =>
                    {
                        testResolveFormatter
                        (() => require('eslint-9.0/use-at-your-own-risk').LegacyESLint);
                    },
                );

                describe_v9
                (
                    'with ESLint 9.x',
                    () =>
                    {
                        testResolveFormatter(() => require('eslint-9.x').ESLint);
                    },
                );

                describe_v9
                (
                    'with LegacyESLint 9.x',
                    () =>
                    {
                        testResolveFormatter
                        (() => require('eslint-9.x/use-at-your-own-risk').LegacyESLint);
                    },
                );

                const describe_v10 = isESLint10Supported ? describe : describe.skip;

                describe_v10
                (
                    'with ESLint 10.0',
                    () =>
                    {
                        testResolveFormatter(() => require('eslint-10.0').ESLint);
                    },
                );
            },
        );

        describe
        (
            'resolveWriter',
            () =>
            {
                it
                (
                    'should default to fancyLog',
                    () =>
                    {
                        const write = util.resolveWriter();
                        assert.equal(write, require('fancy-log'));
                    },
                );

                it
                (
                    'should write to a writable stream',
                    done =>
                    {
                        let written = false;
                        const writable = new Writable({ objectMode: true });
                        const testValue = 'Formatted Output';
                        const writer = util.resolveWriter(writable);
                        writable._write =
                        (chunk, encoding, cb) =>
                        {
                            assert(chunk);
                            assert.equal(chunk, testValue);
                            written = true;
                            cb();
                        };
                        writable
                        .on('error', done)
                        .on
                        (
                            'finish',
                            () =>
                            {
                                assert.equal(written, true);
                                done();
                            },
                        );
                        writer(testValue);
                        writable.end();
                    },
                );
            },
        );

        describe
        (
            'writeResults',
            () =>
            {
                const testResults = [];

                it
                (
                    'should pass the value returned from the formatter to the writer',
                    async () =>
                    {
                        let writeCount = 0;
                        const formattedText = 'something happened';
                        const formatterObj =
                        {
                            format(results)
                            {
                                assert.equal(this, formatterObj);
                                assert.equal(results, testResults);
                                return formattedText;
                            },
                        };
                        await util.writeResults
                        (
                            testResults,
                            formatterObj,
                            value =>
                            {
                                assert(value);
                                assert.equal(value, formattedText);
                                writeCount++;
                            },
                        );
                        assert.equal(writeCount, 1);
                    },
                );

                it
                (
                    'should not write an empty formatted text',
                    async () =>
                    {
                        const formatterObj =
                        {
                            format(results)
                            {
                                assert.equal(this, formatterObj);
                                assert.equal(results, testResults);
                                return '';
                            },
                        };
                        await
                        util.writeResults
                        (testResults, formatterObj, () => assert.fail('Unexpected call'));
                    },
                );

                it
                (
                    'should not write an undefined value',
                    async () =>
                    {
                        const formatterObj =
                        {
                            format(results)
                            {
                                assert.equal(results, testResults);
                            },
                        };
                        await
                        util.writeResults
                        (testResults, formatterObj, () => assert.fail('Unexpected call'));
                    },
                );
            },
        );
    },
);
