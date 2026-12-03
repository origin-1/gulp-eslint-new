'use strict';

const { GULP_DEST_KEY, GULP_WARN_KEY, STYLE_BANNER_KEY, createTransform } =
require('#util');

const { createVinylDirectory, createVinylFile, finishStream }   = require('./test-util');
const { strict: assert }                                        = require('assert');

const { existsSync, promises: { mkdtemp, readFile, rmdir, stat, unlink, utimes, writeFile } } =
require('fs');

const gulpESLintNew                                             = require('gulp-eslint-new');
const { tmpdir }                                                = require('os');
const { join }                                                  = require('path');
const PluginError                                               = require('plugin-error');
const { PassThrough, Transform }                                = require('stream');
const VinylFile                                                 = require('vinyl');

describe
(
    'gulp-eslint-new fix',
    () =>
    {
        it
        (
            'should ignore files with null content',
            done =>
            {
                const file = createVinylDirectory();
                gulpESLintNew.fix().on('finish', done).end(file);
            },
        );

        it
        (
            'should fix only a fixed file',
            done =>
            {
                let actualDestArg;
                const actualFiles = [];
                const testStream =
                gulpESLintNew.fix
                (
                    {
                        [GULP_DEST_KEY]:
                        destArg =>
                        {
                            actualDestArg = destArg;
                            return createTransform
                            (
                                file =>
                                {
                                    actualFiles.push(file);
                                },
                            );
                        },
                    },
                );
                const base = 'foobar';
                assert.equal(actualDestArg({ base }), base);
                const eslintInfo = { fix: true };
                const unfixedFile = createVinylFile('unfixed', 'unfixed');
                unfixedFile.eslint = { };
                unfixedFile._eslintInfo = eslintInfo;
                const fixedFile = createVinylFile('fixed', 'fixed');
                fixedFile.eslint = { fixed: true };
                fixedFile._eslintInfo = eslintInfo;
                const ignoredFile = createVinylFile('ignored', 'ignored');
                const directory = createVinylDirectory();
                testStream.on
                (
                    'finish',
                    () =>
                    {
                        assert.deepEqual(actualFiles, [fixedFile]);
                        done();
                    },
                );
                testStream.write(unfixedFile);
                testStream.write(fixedFile);
                testStream.write(ignoredFile);
                testStream.write(directory);
                testStream.end();
            },
        );

        it
        (
            'should write a fixed file and pass all files through when the next stream is slow',
            async () =>
            {
                const tmpDir = await mkdtemp(join(tmpdir(), 'gulp-eslint-new-'));
                const fixedFilePath = join(tmpDir, 'file0.js');
                try
                {
                    const eslintInfo = { fix: true };
                    const files = [];
                    for (let index = 0; index < 100; index++)
                    {
                        const file =
                        new VinylFile
                        (
                            {
                                base:       tmpDir,
                                path:       join(tmpDir, `file${index}.js`),
                                contents:   Buffer.from('fixed'),
                            },
                        );
                        file.eslint = index ? { } : { fixed: true };
                        file._eslintInfo = eslintInfo;
                        files.push(file);
                    }
                    const actualFiles = [];
                    const slowStream =
                    new Transform
                    (
                        {
                            highWaterMark:  1,
                            objectMode:     true,
                            transform(file, encoding, done)
                            {
                                actualFiles.push(file);
                                setTimeout(done, 1, null, file);
                            },
                        },
                    );
                    const testStream = gulpESLintNew.fix();
                    testStream.pipe(slowStream);
                    for (const file of files)
                        testStream.write(file);
                    testStream.end();
                    await finishStream(slowStream);
                    assert.deepEqual(actualFiles, files);
                    const fixedContents = await readFile(fixedFilePath, 'utf8');
                    assert.equal(fixedContents, 'fixed');
                }
                finally
                {
                    if (existsSync(fixedFilePath))
                        await unlink(fixedFilePath);
                    await rmdir(tmpDir);
                }
            },
        );

        it
        (
            'should update the modification time of a fixed file',
            async () =>
            {
                const tmpDir = await mkdtemp(join(tmpdir(), 'gulp-eslint-new-'));
                const filePath = join(tmpDir, 'file.js');
                try
                {
                    await writeFile(filePath, 'unfixed');
                    const originalTime = new Date(2000, 0, 1);
                    await utimes(filePath, originalTime, originalTime);
                    const file =
                    new VinylFile
                    (
                        {
                            base:       tmpDir,
                            path:       filePath,
                            contents:   Buffer.from('fixed'),
                            stat:       await stat(filePath),
                        },
                    );
                    file.eslint = { fixed: true };
                    file._eslintInfo = { fix: true };
                    const startTime = new Date();
                    await finishStream(gulpESLintNew.fix().end(file));
                    const fixedContents = await readFile(filePath, 'utf8');
                    assert.equal(fixedContents, 'fixed');
                    // Allow for file systems that store timestamps with a low resolution.
                    startTime.setMilliseconds(0);
                    const minExpectedMtime = startTime.getTime();
                    const { mtimeMs } = await stat(filePath);
                    assert(mtimeMs >= minExpectedMtime);
                    assert(file.stat.mtime >= minExpectedMtime);
                }
                finally
                {
                    if (existsSync(filePath))
                        await unlink(filePath);
                    await rmdir(tmpDir);
                }
            },
        );

        it
        (
            'should preserve the working directory of a fixed file',
            async () =>
            {
                const tmpDir = await mkdtemp(join(tmpdir(), 'gulp-eslint-new-'));
                const filePath = join(tmpDir, 'file.js');
                try
                {
                    const file =
                    new VinylFile
                    (
                        {
                            cwd:        tmpDir,
                            path:       filePath,
                            contents:   Buffer.from('fixed'),
                        },
                    );
                    file.eslint = { fixed: true };
                    file._eslintInfo = { fix: true };
                    await finishStream(gulpESLintNew.fix().end(file));
                    const fixedContents = await readFile(filePath, 'utf8');
                    assert.equal(fixedContents, 'fixed');
                    assert.equal(file.cwd, tmpDir);
                    assert.equal(file.base, tmpDir);
                    assert.equal(file.path, filePath);
                }
                finally
                {
                    if (existsSync(filePath))
                        await unlink(filePath);
                    await rmdir(tmpDir);
                }
            },
        );

        it
        (
            'should emit an error raised by the destination stream while idle',
            async () =>
            {
                const destError = Error('Destination stream error');
                let dest;
                const testStream =
                gulpESLintNew.fix
                (
                    {
                        [GULP_DEST_KEY]:
                        () =>
                        {
                            dest = new PassThrough({ objectMode: true });
                            return dest;
                        },
                    },
                );
                dest.emit('error', destError);
                const file = createVinylFile('fixed.js', '');
                file.eslint = { fixed: true };
                file._eslintInfo = { fix: true };
                await assert.rejects
                (
                    finishStream(testStream.end(file)),
                    {
                        constructor:    PluginError,
                        message:        'Destination stream error',
                        plugin:         'gulp-eslint-new',
                        showStack:      true,
                    },
                );
            },
        );

        it
        (
            'should emit an error raised by the destination stream while writing a file',
            async () =>
            {
                const destError = Error('Destination stream error');
                const testStream =
                gulpESLintNew.fix
                (
                    {
                        [GULP_DEST_KEY]:
                        () =>
                        new Transform
                        (
                            {
                                objectMode: true,
                                transform(file, encoding, done)
                                {
                                    done(destError);
                                },
                            },
                        ),
                    },
                );
                const file = createVinylFile('fixed.js', '');
                file.eslint = { fixed: true };
                file._eslintInfo = { fix: true };
                await assert.rejects
                (
                    finishStream(testStream.end(file)),
                    {
                        constructor:    PluginError,
                        message:        'Destination stream error',
                        plugin:         'gulp-eslint-new',
                        showStack:      true,
                    },
                );
            },
        );

        it
        (
            'should raise a warning if a file was linted without the option "fix"',
            done =>
            {
                let warnCount = 0;
                const testStream =
                gulpESLintNew.fix
                (
                    {
                        [GULP_WARN_KEY]:
                        () =>
                        {
                            warnCount++;
                        },
                    },
                );
                const eslintInfo = { };
                {
                    const file1 = createVinylFile('file1.js', '');
                    file1.eslint = { };
                    file1._eslintInfo = eslintInfo;
                    testStream.write(file1);
                }
                {
                    const file2 = createVinylFile('file2.js', '');
                    file2.eslint = { };
                    file2._eslintInfo = eslintInfo;
                    testStream.write(file2);
                }
                testStream.on
                (
                    'finish',
                    () =>
                    {
                        assert.deepEqual(warnCount, 1);
                        done();
                    },
                );
                testStream.end();
            },
        );

        function testWarningBanner(styleBannerResult, expectedBanner)
        {
            return async () =>
            {
                let actualMessage;
                const testStream =
                gulpESLintNew.fix
                (
                    {
                        [GULP_WARN_KEY]:
                        message =>
                        {
                            actualMessage = message;
                        },
                        [STYLE_BANNER_KEY]: () => styleBannerResult,
                    },
                );
                const file = createVinylFile('file.js', '');
                file.eslint = { };
                file._eslintInfo = { };
                await finishStream(testStream.end(file));
                assert.equal(typeof actualMessage, 'string');
                assert(actualMessage.startsWith(`${expectedBanner}\n`));
            };
        }

        it
        (
            'should raise a styled warning',
            testWarningBanner
            (true, '\x1b[1;37m\x1b[40mgulp-eslint-new\x1b[0m \x1b[30m\x1b[43mWARN\x1b[0m'),
        );

        it
        (
            'should raise an unstyled warning',
            testWarningBanner(false, 'gulp-eslint-new WARN'),
        );

        it
        (
            'should emit an error if a linted file has no ESLint instance',
            async () =>
            {
                const file = createVinylFile('file.js', '');
                file.eslint = { };
                await assert.rejects
                (
                    finishStream(gulpESLintNew.fix().end(file)),
                    {
                        constructor:    PluginError,
                        fileName:       file.path,
                        message:        'ESLint information not available',
                        plugin:         'gulp-eslint-new',
                        showStack:      false,
                    },
                );
            },
        );
    },
);
