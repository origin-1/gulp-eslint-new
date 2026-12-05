'use strict';

/**
 * @typedef {import('eslint').ESLint}                       ESLint
 * @typedef {import('./gulp-eslint-new').FormatterFunction} FormatterFunction
 * @typedef {import('./eslint').LintMessage}                LintMessage
 * @typedef {import('./eslint').LintResult}                 LintResult
 * @typedef {import('./gulp-eslint-new').LoadedFormatter}   LoadedFormatter
 * @typedef {import('./gulp-eslint-new').Writer}            Writer
 */

/**
 * @typedef {Object} ESLintInfo
 * @property {string} cwd - Current working directory.
 * @property {ESLint} eslint - Instance of ESLint.
 *
 * @property {boolean | ((message: LintMessage) => unknown) | undefined} fix
 * Value of the `fix` option.
 *
 * @property {string | true | null | undefined} overrideConfigFile
 * Value of the `overrideConfigFile` option.
 */

const { dirname, normalize }    = require('path');
const { Transform }             = require('stream');

const ESLINT_PKG        = Symbol('ESLint package name');
const GULP_DEST_KEY     = Symbol('require("vinyl-fs").dest');
const GULP_WARN_KEY     = Symbol('require("fancy-log").warn');
const STYLE_BANNER_KEY  = Symbol('hasColors');

function compareResultsByFilePath({ filePath: filePath1 }, { filePath: filePath2 })
{
    if (filePath1 > filePath2)
        return 1;
    if (filePath1 < filePath2)
        return -1;
    return 0;
}

const { defineProperty } = Object;

/** Determine if the specified object has the indicated property as its own property. */
const hasOwn = Function.prototype.call.bind(Object.prototype.hasOwnProperty);

/**
 * Determine if a message is an error.
 *
 * @param {LintMessage} message - An ESLint message.
 * @returns {boolean} Whether the message is an error message.
 */
const isErrorMessage = ({ severity }) => severity > 1;

function isEslintrcESLintConstructor({ name, version })
{
    const { satisfies } = require('semver');

    return name === 'ESLint' === satisfies(version, '8');
}

/**
 * Determine if a message is a fatal error.
 *
 * @param {LintMessage} message - An ESLint message.
 * @returns {boolean} Whether the message is a fatal error message.
 */
const isFatalErrorMessage = ({ fatal, severity }) => !!fatal && severity > 1;

/**
 * Determine if a message is a fixable error.
 *
 * @param {LintMessage} message - An ESLint message.
 * @returns {boolean} Whether the message is a fixable error message.
 */
const isFixableErrorMessage = ({ fix, severity }) => fix !== undefined && severity > 1;

/**
 * Determine if a message is a fixable warning.
 *
 * @param {LintMessage} message - An ESLint message.
 * @returns {boolean} Whether the message is a fixable warning message.
 */
const isFixableWarningMessage = ({ fix, severity }) => fix !== undefined && severity === 1;

const isObject = value => Object(value) === value;

/**
 * Determine if a message is a warning.
 *
 * @param {LintMessage} message - An ESLint message.
 * @returns {boolean} Whether the message is a warning message.
 */
const isWarningMessage = ({ severity }) => severity === 1;

exports.ESLINT_PKG          = ESLINT_PKG;
exports.GULP_DEST_KEY       = GULP_DEST_KEY;
exports.GULP_WARN_KEY       = GULP_WARN_KEY;
exports.STYLE_BANNER_KEY    = STYLE_BANNER_KEY;

exports.compareResultsByFilePath = compareResultsByFilePath;

const isExternalRegExp = /^\.\.(?:[/\\]|$)/u;
const isHiddenRegExp = /(?<![^/\\])\.(?!\.?(?:[/\\]|$)|eslintrc\.)/u;
const isInNodeModulesRegExp = /(?<![^/\\])node_modules[/\\]/u;

/**
 * This is a remake of the CLI engine `createIgnoreResult` function with no reference to ESLint CLI
 * options and with a better detection of the ignore reason in some edge cases.
 *
 * @param {string} filePath - Absolute path of checked code file.
 * @param {string} baseDir - Absolute path of base directory.
 * @param {{ name: string, version: string }} eslintConstructor - ESLint constructor.
 * @returns {LintResult} Result with warning by ignore settings.
 */
exports.createIgnoreResult =
(filePath, baseDir, eslintConstructor, { relative, isAbsolute } = require('path')) =>
{
    const { ltr, satisfies } = require('semver');
    let message;
    const relativePath = relative(baseDir, filePath);
    if (isEslintrcESLintConstructor(eslintConstructor))
    {
        if (isHiddenRegExp.test(relativePath))
        {
            message =
            'File ignored by default. Use a negated ignore pattern (like ' +
            '"!<relative/path/to/filename>") to override.';
        }
        else if (isInNodeModulesRegExp.test(relativePath))
        {
            message =
            'File ignored by default. Use a negated ignore pattern like "!**/node_modules/*" to ' +
            'override.';
        }
        else
        {
            message =
            'File ignored because of a matching ignore pattern. Set "ignore" option to false to ' +
            'override.';
        }
    }
    else
    {
        // On Windows, `relative` returns an absolute path if the file is on a different drive.
        if (isExternalRegExp.test(relativePath) || isAbsolute(relativePath))
            message = 'File ignored because outside of base path.';
        else if (isInNodeModulesRegExp.test(relativePath))
        {
            message =
            'File ignored by default because it is located under the node_modules directory. Use ' +
            'ignore pattern "!**/node_modules/**" to override.';
        }
        else
        {
            message =
            'File ignored because it is matched by a global ignore pattern or because no ' +
            'matching configuration was supplied. A file matched by a global ignore pattern can ' +
            'be unignored by setting the "ignore" option to false.';
        }
    }
    const { version } = eslintConstructor;
    const lintMessage = { fatal: false, message, ruleId: null, severity: 1 };
    if (satisfies(version, '>=8.41 <10'))
        lintMessage.nodeType = null;
    const result =
    {
        filePath,
        messages:               [lintMessage],
        errorCount:             0,
        warningCount:           1,
        fixableErrorCount:      0,
        fixableWarningCount:    0,
        fatalErrorCount:        0,
        usedDeprecatedRules:    [],
    };
    if (!ltr(version, '8.8'))
        result.suppressedMessages = [];
    return result;
};

function createPluginError(error)
{
    const PluginError = require('plugin-error');
    if (isObject(error))
    {
        const { message, name, stack } = error;
        const prototype = Object.getPrototypeOf(error);
        error = { __proto__: prototype, ...error, message };
        if (name != null)
            defineProperty(error, 'name', { value: name });
        if (stack)
            error.stack = stack;
    }
    else
        error = { message: error };
    if (!error.message)
        error.message = 'Unknown Error';
    const plugin = error.plugin || 'gulp-eslint-new';
    const showStack = error.showStack !== false;
    // The third argument can be mutated by the call.
    const pluginError = PluginError(plugin, error, { showStack });
    return pluginError;
}

exports.createPluginError = createPluginError;

async function awaitHandler(handler, data, done)
{
    try
    {
        await handler();
    }
    catch (error)
    {
        const pluginError = createPluginError(error);
        done(pluginError);
        return;
    }
    done(null, data);
}

/**
 * Create a transform stream in object mode from synchronous or asynchronous handler functions.
 * All files are passed through the stream.
 * Errors thrown by the handlers will be wrapped in a `PluginError` and emitted from the stream.
 *
 * @param {Function} handleFile
 * A function that is called for each file, with the file object as the only parameter.
 * If the function returns a promise, the file will be passed through the stream after the promise
 * is resolved.
 *
 * @param {Function} [handleFinal]
 * A function that is called with no parameters before closing the stream.
 * If the function returns a promise, the stream will be closed after the promise is resolved.
 *
 * @returns {Transform} A transform stream.
 */
exports.createTransform =
(handleFile, handleFinal) =>
{
    const transform = (file, enc, done) => void awaitHandler(() => handleFile(file), file, done);
    const final = handleFinal ? done => void awaitHandler(handleFinal, null, done) : undefined;
    return new Transform({ autoDestroy: false, objectMode: true, transform, final });
};

/**
 * Count the number of messages for which a predicate function returns `true`.
 *
 * @param {LintMessage[]} messages - ESLint messages to count.
 * @param {CountMessagePredicate} predicate - Function to call for each message.
 * @returns {number} The number of messages for which the predicate function returns `true`.
 *
 * @callback CountMessagePredicate
 * @param {LintMessage} message - ESLint message.
 * @returns {boolean} `true` or `false`, depending on the input.
 */
function countMessages(messages, predicate)
{
    let count = 0;
    for (const message of messages)
    {
        if (predicate(message))
            count++;
    }
    return count;
}

/**
 * Filter result messages and suppressed messages, update error and warning counts.
 *
 * @param {LintResult} result - An ESLint result.
 *
 * @param {(message: LintMessage) => unknown} filter
 * A function that evaluates what messages to keep.
 * It is called with a message as the only argument.
 *
 * @returns {LintResult} A filtered ESLint result.
 */
exports.filterResult =
(result, filter) =>
{
    const { messages, suppressedMessages, ...newResult } = result;
    const predicate = message => filter(message);
    const newMessages = messages.filter(predicate);
    newResult.messages = newMessages;
    // `suppressedMessages` is not available in older ESLint 8 versions.
    if (suppressedMessages)
        newResult.suppressedMessages = suppressedMessages.filter(predicate);
    newResult.errorCount          = countMessages(newMessages, isErrorMessage);
    newResult.warningCount        = countMessages(newMessages, isWarningMessage);
    newResult.fixableErrorCount   = countMessages(newMessages, isFixableErrorMessage);
    newResult.fixableWarningCount = countMessages(newMessages, isFixableWarningMessage);
    newResult.fatalErrorCount     = countMessages(newMessages, isFatalErrorMessage);
    return newResult;
};

/**
 * Determine the base directory used by ESLint to resolve the relative path of a file.
 * With flat config, this is the directory of the config file found by ESLint for the specified
 * file. If the option `overrideConfigFile` is set, or if no config file is found, the base
 * directory is the current working directory.
 * With eslintrc config, the base directory is always the current working directory.
 *
 * @param {ESLintInfo} eslintInfo
 * Current directory, instance of ESLint, and value of the `overrideConfigFile` option.
 *
 * @param {string} filePath - Absolute path of checked code file.
 * @returns {Promise<string>} The base directory.
 */
exports.getBaseDir =
async ({ cwd, eslint, overrideConfigFile }, filePath) =>
{
    if (!overrideConfigFile && !isEslintrcESLintConstructor(eslint.constructor))
    {
        // `findConfigFile` is not available in ESLint before version 8.40.
        if (typeof eslint.findConfigFile === 'function')
        {
            const configFilePath = await eslint.findConfigFile(filePath);
            if (configFilePath)
                return dirname(configFilePath);
        }
    }
    return cwd;
};

/**
 * Determine if colors should be used in the output.
 * The gulp CLI flags `--no-color` and `--color` take precedence over the color support of the
 * standard output stream.
 *
 * @returns {boolean} Whether colors should be used.
 */
exports.hasColors =
({ argv, stdout } = process) =>
{
    if (argv.includes('--no-color'))
        return false;
    if (argv.includes('--color'))
        return true;
    // `hasColors` is only available if the standard output stream is a TTY.
    return typeof stdout.hasColors === 'function' && stdout.hasColors();
};

exports.hasOwn = hasOwn;

exports.isErrorMessage = isErrorMessage;

exports.isEslintrcESLintConstructor = isEslintrcESLintConstructor;

exports.isWarningMessage = isWarningMessage;

const makeNPMLink =
anchor =>
{
    const { version } = require('gulp-eslint-new/package.json');
    const npmLink = `https://www.npmjs.com/package/gulp-eslint-new/v/${version}#${anchor}`;
    return npmLink;
};

exports.makeNPMLink = makeNPMLink;

const FORBIDDEN_OPTIONS =
[
    'cache',
    'cacheFile',
    'cacheLocation',
    'cacheStrategy',
    'concurrency',
    'errorOnUnmatchedPattern',
    'extensions',
    'globInputPaths',
    'passOnNoPatterns',
];

const requireESLint = eslintPkg => require(eslintPkg).ESLint;

function requireEslintrcESLint(eslintPkg)
{
    const { LegacyESLint } = require(`${eslintPkg}/use-at-your-own-risk`);
    if (LegacyESLint) return LegacyESLint;

    const { satisfies } = require('semver');
    const { ESLint } = require(eslintPkg);
    if (satisfies(ESLint.version, '8')) return ESLint;

    const message =
    'The version of ESLint you are using does not support eslintrc config. ' +
    'Eslintrc config is only available in ESLint 8 or 9.';
    throw Error(message);
}

function requireFlatESLint(eslintPkg)
{
    const { FlatESLint } = require(`${eslintPkg}/use-at-your-own-risk`);
    if (FlatESLint) return FlatESLint;

    const { satisfies } = require('semver');
    const { ESLint } = require(eslintPkg);
    if (!satisfies(ESLint.version, '8')) return ESLint;

    const message =
    'The version of ESLint you are using does not support flat config. ' +
    'Flat config is available in ESLint 8.21 or later.';
    throw Error(message);
}

/**
 * Throw an error about invalid options passed to gulp-eslint-new.
 *
 * @param {string} message - The error message.
 * @throws An error with code `"ESLINT_INVALID_OPTIONS"` and the specified message.
 */
function throwInvalidOptionError(message)
{
    const error = Error(message);
    Error.captureStackTrace(error, throwInvalidOptionError);
    error.code = 'ESLINT_INVALID_OPTIONS';
    throw error;
}

/**
 * Organize and partially validate the options passed to gulp-eslint-new.
 *
 * @param {Record.<string | symbol, unknown> | string} [options]
 * Options to organize, or the path to a configuration file.
 * @returns {OrganizedOptions} Organized options.
 *
 * @typedef {Object} OrganizedOptions
 * @property {() => Function} createESLint
 * @property {Object.<string, unknown>} eslintOptions
 * @property {boolean | ((message: LintMessage) => unknown)} [quiet]
 * @property {boolean} [warnIgnored]
 */
exports.organizeOptions =
(options = { }) =>
{
    if (typeof options === 'string')
    {
        const organizedOptions =
        {
            createESLint:   () => requireESLint('eslint'),
            eslintOptions:  { cwd: process.cwd(), overrideConfigFile: options },
        };
        return organizedOptions;
    }
    {
        const invalidOptions = FORBIDDEN_OPTIONS.filter(option => hasOwn(options, option));
        if (invalidOptions.length)
            throwInvalidOptionError(`Invalid options: ${invalidOptions.join(', ')}`);
    }
    const
    { [ESLINT_PKG]: eslintPkg = 'eslint', configType, quiet, warnIgnored, ...eslintOptions } =
    options;
    if (configType != null && configType !== 'eslintrc' && configType !== 'flat')
        throw Error('Option configType must be one of "eslintrc", "flat", null, or undefined');
    {
        const type = typeof quiet;
        if (type !== 'boolean' && type !== 'function' && type !== 'undefined')
            throw Error('Option quiet must be a boolean, a function, or undefined');
    }
    {
        const type = typeof warnIgnored;
        if (type !== 'boolean' && type !== 'undefined')
            throw Error('Option warnIgnored must be a boolean or undefined');
    }
    let requireFn;
    switch (configType)
    {
    default:
        requireFn = requireESLint;
        break;
    case 'eslintrc':
        requireFn = requireEslintrcESLint;
        break;
    case 'flat':
        requireFn = requireFlatESLint;
        break;
    }
    const createESLint = () => requireFn(eslintPkg);
    const organizedOptions = { createESLint, eslintOptions, quiet, warnIgnored };
    {
        const { cwd } = eslintOptions;
        eslintOptions.cwd =
        cwd === undefined ? process.cwd() : typeof cwd === 'string' ? normalize(cwd) : cwd;
    }
    if (quiet)
    {
        // As with the ESLint CLI option `--quiet`, don't fix problems that are filtered out.
        const { fix } = eslintOptions;
        if (fix === true || typeof fix === 'function')
        {
            const filter = typeof quiet === 'function' ? quiet : isErrorMessage;
            eslintOptions.fix =
            fix === true ?
            message => filter(message) : message => filter(message) && fix(message);
        }
    }
    return organizedOptions;
};

/**
 * Resolve a formatter from a string.
 * If a function is specified, it will be treated as a formatter function and wrapped in an object
 * appropriately.
 *
 * @param {ESLintInfo} eslintInfo
 * Current directory and instance of ESLint used to load and configure the formatter.
 *
 * @param {string | LoadedFormatter | FormatterFunction} [formatter]
 * A name or path of a formatter, a formatter object or a formatter function.
 *
 * @returns {Promise<LoadedFormatter>} An ESLint formatter.
 */
exports.resolveFormatter =
async ({ cwd, eslint }, formatter) =>
{
    if (formatter === undefined)
    {
        const { format } = await eslint.loadFormatter();
        const formatterObj =
        {
            format:
            results =>
            {
                const stylishText = format(results);
                const text =
                stylishText
                .replace
                (
                    / with the `--fix` option\.(?=(?:\u001b\[\d+m|\n)+$)/u,
                    ` - see ${makeNPMLink('autofix')}`,
                );
                return text;
            },
        };
        return formatterObj;
    }
    if (isObject(formatter) && typeof formatter.format === 'function')
        return formatter;
    if (typeof formatter === 'function')
    {
        return {
            format:
            results =>
            {
                results.sort(compareResultsByFilePath);
                return formatter
                (
                    results,
                    {
                        cwd,
                        get rulesMeta()
                        {
                            const rulesMeta = eslint.getRulesMetaForResults(results);
                            defineProperty(this, 'rulesMeta', { value: rulesMeta });
                            return rulesMeta;
                        },
                    },
                );
            },
        };
    }
    // Use ESLint to look up formatter references.
    return eslint.loadFormatter(formatter);
};

/**
 * Resolve a writer function used to write formatted ESLint messages.
 *
 * @param {Writer | NodeJS.WritableStream} [writer=require('fancy-log')]
 * A stream or function to resolve as a format writer.
 *
 * @returns {Writer} A function that writes formatted messages.
 */
exports.resolveWriter =
(writer = require('fancy-log')) =>
{
    if (isObject(writer))
    {
        const { write } = writer;
        if (typeof write === 'function')
            writer = write.bind(writer);
    }
    return writer;
};

/**
 * Write formatted ESLint messages.
 *
 * @param {LintResult[]} results - A list of ESLint results.
 * @param {LoadedFormatter} formatterObj - A formatter object.
 * @param {Writer} [writer] - A function used to write formatted ESLint messages.
 */
exports.writeResults =
async (results, formatterObj, writer) =>
{
    const message = await formatterObj.format(results, { });
    if (writer && message != null && message !== '')
        await writer(message);
};
