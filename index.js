/*
Copyright (c) 2014, Yahoo! Inc. All rights reserved.
Copyrights licensed under the New BSD License.
See the accompanying LICENSE file for terms.
*/

'use strict';

// Generate an internal UID to make the regexp pattern harder to guess.
var UID_LENGTH          = 16;
var UID                 = generateUID();
var PLACE_HOLDER_REGEXP = new RegExp('(\\\\)?"@__(F|R|D|M|S|A|U|I|B|L|N|P)-' + UID + '-(\\d+)__@"', 'g');

// Not global: `.test()` on a `/g` regexp advances `lastIndex`, so a second
// call could start past a `[native code]` match and wrongly report a native
// function as safe to serialize.
var IS_NATIVE_CODE_REGEXP = /\{\s*\[native code\]\s*\}/;
var WHITESPACE_REGEXP = /\s/;
var WORD_CHAR_REGEXP = /\w/;
var UNSAFE_CHARS_REGEXP   = /[<>\/\u2028\u2029]/g;
// Matches a script end tag (case-insensitive) for XSS protection: either a
// literal `</script>`, or a bare `</script` followed by one of the other
// characters (TAB, LF, FF, CR, SPACE, `/`) that the HTML tokenizer treats as
// ending the tag name (see the WHATWG "script data end tag name state"). Any
// other following character means the tokenizer emits `</script` as text and
// stays in script data, so only these need neutralizing. The bare-prefix form
// matters because the matching `>` could be supplied by a different
// serialized value later in the output, so escaping stops there without
// waiting for a closing `>`. For the same reason the bare form also matches
// at the very end of the string: each function body is escaped on its own, so
// a body ending in `</script` can't see the delimiter (e.g. the newline added
// by the `space` option) that the surrounding output supplies next
// (PSECBUGS-118415). A trailing backslash is not a delimiter here
// (that's a JS-level concern, not an HTML one), so this doesn't affect tagged
// template literals like `String.raw`.
//
// The `[^<>]*` in the first alternative excludes `<`, which is load-bearing:
// it was previously `[^>]*`, letting a single match run from one `</script`
// to the next `>` anywhere in the source and swallow a complete `</script>`
// in between. Only one replacement is emitted per match, so the swallowed tag
// survived verbatim in the output (PSECBUGS-117112). Because a match can no
// longer contain a second `<`, every `</script` in the source is either the
// start of its own match or is followed by a non-delimiter — and the latter
// the tokenizer never treats as an end tag.
//
// `<!--` is matched too: followed by `<script` it puts the tokenizer in the
// "script data double escaped" state, where `</script>` no longer ends the
// element.
var SCRIPT_CLOSE_REGEXP = /<\/script[^<>]*>|<\/script(?=$|[\t\n\f\r \/>])|<!--/gi;

// Mapping of unsafe HTML and invalid JavaScript line terminator chars to their
// Unicode char counterparts which are safe to use in JavaScript strings.
var ESCAPED_CHARS = {
    '<'     : '\\u003C',
    '>'     : '\\u003E',
    '/'     : '\\u002F',
    '\u2028': '\\u2028',
    '\u2029': '\\u2029'
};

function escapeUnsafeChars(unsafeChar) {
    return ESCAPED_CHARS[unsafeChar];
}

// Keywords after which `/` starts a regex. A switch avoids matching inherited
// names like `constructor`.
function keywordPrecedesRegex(word) {
    switch (word) {
        case 'return': case 'typeof': case 'instanceof': case 'in': case 'of':
        case 'new': case 'delete': case 'void': case 'throw': case 'case':
        case 'do': case 'else': case 'yield': case 'await':
            return true;
        default:
            return false;
    }
}

function isIdentifierCode(code) {
    return (code >= 48 && code <= 57) || (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) || code === 95 || code === 36 || code > 127;
}

// An unescaped line break ends the string, so an unterminated quote can't
// swallow the rest.
function scanString(str, start, quote) {
    var length = str.length;
    var i = start + 1;
    while (i < length) {
        var code = str.charCodeAt(i);
        if (code === 92) {
            i += (str.charCodeAt(i + 1) === 13 && str.charCodeAt(i + 2) === 10) ? 3 : 2;
        } else if (code === quote) {
            return i + 1;
        } else if (code === 10 || code === 13) {
            return i;
        } else {
            i++;
        }
    }
    return length;
}

// Returns -1 if the text at `start` can't be a regex literal.
function scanRegex(str, start) {
    var length = str.length;
    var inClass = false;
    var i = start + 1;
    while (i < length) {
        var code = str.charCodeAt(i);
        if (code === 92) {
            i += 2;
            continue;
        }
        if (code === 10 || code === 13) {
            return -1;
        }
        if (code === 91) {
            inClass = true;
        } else if (code === 93) {
            inClass = false;
        } else if (code === 47 && !inClass) {
            return i + 1;
        }
        i++;
    }
    return -1;
}

function lineEnd(str, start) {
    var length = str.length;
    for (var i = start; i < length; i++) {
        var code = str.charCodeAt(i);
        if (code === 10 || code === 13) {
            return i;
        }
    }
    return length;
}

// Returns the [start, end) spans of strings, template text, regexes and
// comments. Single linear pass, so hostile source can't cause ReDoS. It is a
// heuristic, not a parser: a wrong regex-vs-division guess only changes how
// `</script` is neutralized, never whether it is.
function findLiteralSpans(str) {
    var spans = [];
    var length = str.length;
    // Per open `{`: true if it opened a template `${`.
    var braces = [];
    // Per open `(`: true if it follows `if`/`for`/`while`/`with`.
    var parens = [];
    var regexAllowed = true;
    var lastWord = '';
    var afterDot = false;
    var templateStart = -1;
    var regexRetryAt = 0;
    var i = 0;

    while (i < length) {
        var code = str.charCodeAt(i);

        if (templateStart >= 0) {
            if (code === 92) {
                i += 2;
            } else if (code === 96) {
                i++;
                spans.push([templateStart, i]);
                templateStart = -1;
                regexAllowed = false;
                lastWord = '';
            } else if (code === 36 && str.charCodeAt(i + 1) === 123) {
                i += 2;
                spans.push([templateStart, i]);
                templateStart = -1;
                braces.push(true);
                regexAllowed = true;
                lastWord = '';
            } else {
                i++;
            }
            continue;
        }

        if (code <= 32 || (code >= 0xA0 && WHITESPACE_REGEXP.test(str.charAt(i)))) {
            i++;
            continue;
        }

        var end;
        if (code === 39 || code === 34) {
            end = scanString(str, i, code);
            spans.push([i, end]);
            i = end;
            regexAllowed = false;
            lastWord = '';
            afterDot = false;
        } else if (code === 96) {
            templateStart = i;
            i++;
        } else if (code === 47) {
            var next = str.charCodeAt(i + 1);
            if (next === 47) {
                end = lineEnd(str, i + 2);
                spans.push([i, end]);
                i = end;
            } else if (next === 42) {
                end = str.indexOf('*/', i + 2);
                end = end === -1 ? length : end + 2;
                spans.push([i, end]);
                i = end;
            } else {
                end = regexAllowed && i >= regexRetryAt ? scanRegex(str, i) : -1;
                if (end === -1) {
                    // Avoid rescanning the same line from every later `/`.
                    if (regexAllowed && i >= regexRetryAt) {
                        regexRetryAt = lineEnd(str, i);
                    }
                    i++;
                    regexAllowed = true;
                } else {
                    spans.push([i, end]);
                    i = end;
                    regexAllowed = false;
                }
                lastWord = '';
                afterDot = false;
            }
        } else if (isIdentifierCode(code)) {
            var wordStart = i;
            while (i < length && isIdentifierCode(str.charCodeAt(i))) {
                i++;
            }
            lastWord = str.slice(wordStart, i);
            regexAllowed = !afterDot && keywordPrecedesRegex(lastWord);
            afterDot = false;
        } else {
            if (code === 123) {
                braces.push(false);
                regexAllowed = true;
            } else if (code === 125) {
                if (braces.length > 0 && braces.pop()) {
                    templateStart = i;
                } else {
                    regexAllowed = true;
                }
            } else if (code === 40) {
                parens.push(lastWord === 'if' || lastWord === 'for' || lastWord === 'while' || lastWord === 'with');
                regexAllowed = true;
            } else if (code === 41) {
                regexAllowed = parens.length > 0 ? parens.pop() : false;
            } else if (code === 93) {
                regexAllowed = false;
            } else if ((code === 43 || code === 45) && str.charCodeAt(i + 1) === code) {
                // `++` / `--`: assume postfix, so a following `/` divides.
                i++;
                regexAllowed = false;
            } else {
                regexAllowed = true;
            }
            afterDot = code === 46;
            lastWord = '';
            i++;
        }
    }

    if (templateStart >= 0) {
        spans.push([templateStart, length]);
    }
    return spans;
}

// Escape function body for XSS protection while preserving arrow function
// syntax (=>), comparison operators, and regex literals: only script end
// tags, HTML comment openers, and line terminators are escaped.
function escapeFunctionBody(str) {
    var spans = findLiteralSpans(str);

    // Matches and spans are both ordered, so one forward cursor suffices.
    var spanCursor = 0;

    str = str.replace(SCRIPT_CLOSE_REGEXP, function(match, offset) {
        while (spanCursor < spans.length && spans[spanCursor][1] <= offset) {
            spanCursor++;
        }
        var span = spans[spanCursor];
        var inLiteral = !!span && offset >= span[0] && offset < span[1];

        if (match.charAt(1) === '!') {
            if (!inLiteral) {
                // Can't be rewritten safely in code position.
                throw new TypeError('Function source contains `<!--` outside of a string, template, regular expression, or comment');
            }
            return '\\u003C!--';
        }

        if (!inLiteral) {
            // In plain code, `<` and `/` may be real tokens (comparison,
            // regex delimiter, division, ...), so they can't be rewritten
            // as unicode escapes without breaking syntax. A space is a
            // no-op here but still breaks up the `</script` sequence.
            return '< ' + match.slice(1);
        }
        // Inside a literal the text must be preserved, so unicode-escape.
        // A match can run past the literal's end into code; keep that part.
        var escapedLength = Math.min(match.length, span[1] - offset);
        return match.slice(0, escapedLength).replace(/</g, '\\u003C').replace(/\//g, '\\u002F').replace(/>/g, '\\u003E') +
            match.slice(escapedLength);
    });
    str = str.replace(/\u2028/g, '\\u2028');
    str = str.replace(/\u2029/g, '\\u2029');
    return str;
}

// An unterminated comment is left unconsumed.
function skipSpaceAndComments(str, i) {
    var length = str.length;
    while (i < length) {
        if (WHITESPACE_REGEXP.test(str.charAt(i))) {
            i++;
            continue;
        }
        if (str.charCodeAt(i) === 47) {
            var next = str.charCodeAt(i + 1);
            var end;
            if (next === 42) {
                end = str.indexOf('*/', i + 2);
                if (end === -1) {
                    break;
                }
                i = end + 2;
                continue;
            }
            if (next === 47) {
                end = str.indexOf('\n', i + 2);
                if (end === -1) {
                    break;
                }
                i = end + 1;
                continue;
            }
        }
        break;
    }
    return i;
}

// Returns 0 when there is no `async` prefix.
function asyncPrefixEnd(str) {
    if (!str.startsWith('async')) {
        return 0;
    }
    var end = skipSpaceAndComments(str, 5);
    return end > 5 ? end : 0;
}

function startsWithWord(str, index, word) {
    return str.startsWith(word, index) && !WORD_CHAR_REGEXP.test(str.charAt(index + word.length));
}

// Classify the outer function, not a declaration or arrow inside its body.
function isPureFunction(str) {
    return startsWithWord(str, asyncPrefixEnd(str), 'function');
}

// A concise method named `class` is followed by `(`, unlike a class expression.
function isClass(str) {
    if (!startsWithWord(str, 0, 'class')) {
        return false;
    }
    var index = skipSpaceAndComments(str, 5);
    if (index >= str.length) {
        return false;
    }
    var ch = str.charAt(index);
    return ch === '{' || !(ch === '(' || ch === '/' || WHITESPACE_REGEXP.test(ch));
}

function arrowStartsAt(str, index) {
    var length = str.length;
    var end;

    if (str.charAt(index) === '(') {
        var from = index + 1;
        while ((end = str.indexOf('=>', from)) !== -1) {
            var close = end - 1;
            while (close > index && WHITESPACE_REGEXP.test(str.charAt(close))) {
                close--;
            }
            if (close > index && str.charAt(close) === ')') {
                return true;
            }
            from = end + 1;
        }
        return false;
    }

    // Single bare parameter, with `=>` inside the run (`x=>1`) or after it.
    end = index;
    while (end < length) {
        var ch = str.charAt(end);
        if (ch === '(' || ch === ')' || ch === '/' || WHITESPACE_REGEXP.test(ch)) {
            break;
        }
        end++;
    }
    if (end === index) {
        return false;
    }
    var arrow = str.indexOf('=>', index + 1);
    if (arrow !== -1 && arrow < end) {
        return true;
    }
    return str.startsWith('=>', skipSpaceAndComments(str, end));
}

function isArrowFunction(str) {
    // Method names can contain `=>`.
    var nameStart = str.startsWith('async') ? skipSpaceAndComments(str, 5) : 0;
    if (/["'\[*]/.test(str.charAt(nameStart))) {
        return false;
    }
    var prefixEnd = asyncPrefixEnd(str);
    return arrowStartsAt(str, prefixEnd) || (prefixEnd > 0 && arrowStartsAt(str, 0));
}

// Finds a method's parameter list. In `code`, quoted and computed names are `"`.
function scanMethodHead(str) {
    var spans = findLiteralSpans(str);
    var spanCursor = 0;
    var depth = 0;
    var code = '';
    var i = 0;
    while (i < str.length) {
        while (spanCursor < spans.length && spans[spanCursor][1] <= i) {
            spanCursor++;
        }
        var ch = str.charAt(i);
        if (spanCursor < spans.length && spans[spanCursor][0] <= i) {
            if (depth === 0) {
                code += ch === '/' ? ' ' : '"';
            }
            i = spans[spanCursor][1];
            continue;
        }
        if (ch === '[') {
            if (depth++ === 0) {
                code += '"';
            }
        } else if (ch === ']') {
            depth--;
        } else if (depth === 0) {
            if (ch === '(') {
                return { argsStartsAt: i, code: code };
            }
            code += ch;
        }
        i++;
    }
    return null;
}

// Captured once so overridden `entries()`/`values()`/`forEach()` on a Map or
// Set can't make serialization loop forever.
var mapForEach = Map.prototype.forEach;
var setForEach = Set.prototype.forEach;

function collectMapEntries(map) {
    var entries = [];
    mapForEach.call(map, function (value, key) {
        entries[entries.length] = [key, value];
    });
    return entries;
}

function collectSetValues(set) {
    var values = [];
    setForEach.call(set, function (value) {
        values[values.length] = value;
    });
    return values;
}

// Keep in sync with the options read in `serialize()` below.
var OPTION_NAMES = ['space', 'isJSON', 'unsafe', 'ignoreFunction'];

// Copy only the options set on the object itself, so a value inherited from a
// polluted `Object.prototype` (e.g. `unsafe`) can't turn off escaping.
function ownOptions(options) {
    var result = Object.create(null);
    for (var i = 0; i < OPTION_NAMES.length; i++) {
        if (Object.prototype.hasOwnProperty.call(options, OPTION_NAMES[i])) {
            result[OPTION_NAMES[i]] = options[OPTION_NAMES[i]];
        }
    }
    return result;
}

function generateUID() {
    var bytes = crypto.getRandomValues(new Uint8Array(UID_LENGTH));
    var result = '';
    for(var i=0; i<UID_LENGTH; ++i) {
        result += bytes[i].toString(16);
    }
    return result;
}

// `seen` is internal (cycle detection across recursive calls); the public
// export below only exposes (obj, options).
function serialize(obj, options, seen) {
    options || (options = {});

    // Containers (Map/Set/sparse array/own-`__proto__` object) currently
    // being serialized through a placeholder, across the recursive calls
    // below. JSON.stringify() rejects circular plain objects itself, but a
    // cycle that passes through one of these containers would otherwise
    // recurse until the stack overflows. Entries are removed once their
    // placeholder is done, so shared (non-circular) references still work.
    seen || (seen = new Set());

    // Backwards-compatibility for `space` as the second argument.
    if (typeof options === 'number' || typeof options === 'string') {
        options = {space: options};
    }

    options = ownOptions(options);

    var functions = [];
    var regexps   = [];
    var dates     = [];
    var maps      = [];
    var sets      = [];
    var arrays    = [];
    var undefs    = [];
    var infinities= [];
    var negativeZeros = [];
    var bigInts = [];
    var urls = [];
    var protoObjects = [];

    // `"__proto__": v` in an object literal sets the prototype, so own
    // `__proto__` keys go through `Object.fromEntries()` instead.
    function protoObjectPlaceholder(value) {
        if (typeof value === 'object' && value !== null && !Array.isArray(value) &&
            Object.prototype.hasOwnProperty.call(value, '__proto__')) {
            return '@__P-' + UID + '-' + (protoObjects.push(value) - 1) + '__@';
        }
    }

    // For `isJSON`: leaves everything else as plain JSON.
    function protoOnlyReplacer(key, value) {
        return protoObjectPlaceholder(value) || value;
    }

    // Returns placeholders for functions and regexps (identified by index)
    // which are later replaced by their string representation.
    function replacer(key, value) {

        // If the value is an object w/ a toJSON method, toJSON is called before
        // the replacer runs, so we use this[key] to get the non-toJSONed value.
        var origValue = this[key];
        var type = typeof origValue;

        // An invalid Date stringifies to `null` via `toJSON()`, but it must
        // still reach the Date handling below so it round-trips as a Date.
        if (!value && value !== undefined && value !== BigInt(0) && !Object.is(origValue, -0) && !Number.isNaN(value) && !(origValue instanceof Date)) {
            return value;
        }

        if (type === 'object') {
            if(origValue instanceof RegExp) {
                return '@__R-' + UID + '-' + (regexps.push(origValue) - 1) + '__@';
            }

            if(origValue instanceof Date) {
                return '@__D-' + UID + '-' + (dates.push(origValue) - 1) + '__@';
            }

            if(origValue instanceof Map) {
                return '@__M-' + UID + '-' + (maps.push(origValue) - 1) + '__@';
            }

            if(origValue instanceof Set) {
                return '@__S-' + UID + '-' + (sets.push(origValue) - 1) + '__@';
            }

            if(Array.isArray(origValue)) {
                var isSparse = Object.keys(origValue).length !== origValue.length;
                if (isSparse) {
                    return '@__A-' + UID + '-' + (arrays.push(origValue) - 1) + '__@';
                }
            }

            if(origValue instanceof URL) {
                return '@__L-' + UID + '-' + (urls.push(origValue) - 1) + '__@';
            }
        }

        var protoPlaceholder = protoObjectPlaceholder(value);
        if (protoPlaceholder) {
            return protoPlaceholder;
        }

        if (type === 'function') {
            if (options.ignoreFunction) {
                // Let JSON.stringify omit functions without mutating the input.
                return value;
            }
            return '@__F-' + UID + '-' + (functions.push(origValue) - 1) + '__@';
        }

        if (type === 'undefined') {
            return '@__U-' + UID + '-' + (undefs.push(origValue) - 1) + '__@';
        }

        // NaN, Infinity and -Infinity, which JSON would turn into `null`.
        if (type === 'number' && !isFinite(origValue)) {
            return '@__I-' + UID + '-' + (infinities.push(origValue) - 1) + '__@';
        }

        if (type === 'number' && Object.is(origValue, -0)) {
            return '@__N-' + UID + '-' + (negativeZeros.push(origValue) - 1) + '__@';
        }

        if (type === 'bigint') {
            return '@__B-' + UID + '-' + (bigInts.push(origValue) - 1) + '__@';
        }

        return value;
    }

    function serializeFunc(fn, options) {
      var serializedFn = fn.toString();

      // A spoofed `toString()` can return a non-string whose `replace()` is
      // attacker-controlled, which would let it pass through
      // `escapeFunctionBody()` unescaped and inject markup into the output.
      if (typeof serializedFn !== 'string') {
          throw new TypeError('Function.toString() must return a string');
      }

      if (IS_NATIVE_CODE_REGEXP.test(serializedFn)) {
          throw new TypeError('Serializing native function: ' + fn.name);
      }

      // Escape unsafe HTML characters in function body for XSS protection
      if (options && options.unsafe !== true) {
          serializedFn = escapeFunctionBody(serializedFn);
      }

      // Function and class expressions can be emitted without method conversion.
      if(isPureFunction(serializedFn) || isClass(serializedFn)) {
          return serializedFn;
      }

      // `async(` starts a method named `async` or an async arrow function. Only
      // the arrow function is an AsyncFunction, so the source needs no parsing. The
      // name check leaves functions with a custom `toString` alone.
      var asyncArgsAt = serializedFn.startsWith('async') ? skipSpaceAndComments(serializedFn, 5) : 0;
      if (asyncArgsAt > 0 && serializedFn.charAt(asyncArgsAt) === '(') {
          var isMethod = fn.name === 'async' && Object.prototype.toString.call(fn) !== '[object AsyncFunction]';
          return isMethod ? 'function' + serializedFn.slice(asyncArgsAt) : serializedFn;
      }

      // arrow functions, example: arg1 => arg1+5
      if(isArrowFunction(serializedFn)) {
          return serializedFn;
      }

      var head = scanMethodHead(serializedFn);

      // enhanced literal objects, example: {key() {}}
      if(head && head.argsStartsAt > 0) {
          var isAsync = /^async(?=[\s*"])\s*\S/.test(head.code);
          return (isAsync ? 'async ' : '') + 'function'
            + (head.code.indexOf('*') > -1 ? '*' : '')
            + serializedFn.substr(head.argsStartsAt);
      }

      // arrow functions
      return serializedFn;
    }

    // Check if the parameter is function
    if (options.ignoreFunction && typeof obj === "function") {
        obj = undefined;
    }
    // Protects against `JSON.stringify()` returning `undefined`, by serializing
    // to the literal string: "undefined".
    if (obj === undefined) {
        return String(obj);
    }

    var str;

    // Creates a JSON string representation of the value.
    // NOTE: Node 0.12 goes into slow mode with extra JSON.stringify() args.
    if (options.isJSON && !options.space) {
        str = JSON.stringify(obj);
    } else {
        str = JSON.stringify(obj, options.isJSON ? null : replacer, options.space);
    }

    // The `isJSON` fast path skips the replacer; redo it only for `__proto__`.
    if (options.isJSON && typeof str === 'string' && str.indexOf('"__proto__":') !== -1) {
        str = JSON.stringify(obj, protoOnlyReplacer, options.space);
    }

    // Protects against `JSON.stringify()` returning `undefined`, by serializing
    // to the literal string: "undefined".
    if (typeof str !== 'string') {
        return String(str);
    }

    // Replace unsafe HTML and invalid JavaScript line terminator chars with
    // their safe Unicode char counterpart. This _must_ happen before the
    // regexps and functions are serialized and added back to the string.
    if (options.unsafe !== true) {
        str = str.replace(UNSAFE_CHARS_REGEXP, escapeUnsafeChars);
    }

    if (functions.length === 0 && regexps.length === 0 && dates.length === 0 && maps.length === 0 && sets.length === 0 && arrays.length === 0 && undefs.length === 0 && infinities.length === 0 && negativeZeros.length === 0 && bigInts.length === 0 && urls.length === 0 && protoObjects.length === 0) {
        return str;
    }

    function serializeContainer(container, value) {
        if (seen.has(container)) {
            throw new TypeError('Converting circular structure to JSON');
        }
        seen.add(container);
        try {
            return serialize(value, options, seen);
        } finally {
            seen.delete(container);
        }
    }

    // Replaces all occurrences of function, regexp, date, map and set placeholders in the
    // JSON string with their string representations. If the original value can
    // not be found, then `undefined` is used.
    return str.replace(PLACE_HOLDER_REGEXP, function (match, backSlash, type, valueIndex) {
        // The placeholder may not be preceded by a backslash. This is to prevent
        // replacing things like `"a\"@__R-<UID>-0__@"` and thus outputting
        // invalid JS.
        if (backSlash) {
            return match;
        }

        if (type === 'D') {
            // An invalid Date has no ISO string (`toISOString()` throws), so
            // emit it in the `new Date(NaN)` form that recreates it. Read the
            // time through the intrinsic so a spoofed `getTime()` cannot
            // disguise a valid date as invalid; a fake Date without the
            // internal slot falls through to the ISO validation below.
            var time;
            try {
                time = Date.prototype.getTime.call(dates[valueIndex]);
            } catch (e) {
                time = undefined;
            }
            if (Number.isNaN(time)) {
                return 'new Date(NaN)';
            }
            // Validate ISO string format to prevent code injection via spoofed toISOString()
            var isoStr = String(dates[valueIndex].toISOString());
            if (!/^(?:\d{4}|[+-]\d{6})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(isoStr)) {
                throw new TypeError('Invalid Date ISO string');
            }
            return "new Date(\"" + isoStr + "\")";
        }

        if (type === 'R') {
            // Sanitize flags to prevent code injection (only allow valid RegExp flag characters)
            var flags = String(regexps[valueIndex].flags).replace(/[^gimsuydv]/g, '');
            var regexpSource = regexps[valueIndex].source;
            if (typeof regexpSource !== 'string') {
                throw new TypeError('RegExp.source must be a string');
            }
            return "new RegExp(" + serialize(regexpSource) + ", \"" + flags + "\")";
        }

        if (type === 'M') {
            return "new Map(" + serializeContainer(maps[valueIndex], collectMapEntries(maps[valueIndex])) + ")";
        }

        if (type === 'S') {
            return "new Set(" + serializeContainer(sets[valueIndex], collectSetValues(sets[valueIndex])) + ")";
        }

        if (type === 'P') {
            var protoObject = protoObjects[valueIndex];
            // Drop what `JSON.stringify()` omits from objects, which would
            // otherwise become `null` in the entries array.
            var omitFunctions = options.ignoreFunction || options.isJSON;
            var protoEntries = Object.keys(protoObject).filter(function (key) {
                var entryType = typeof protoObject[key];
                return entryType !== 'symbol' &&
                    !(omitFunctions && entryType === 'function') &&
                    !(options.isJSON && entryType === 'undefined');
            }).map(function (key) {
                return [key, protoObject[key]];
            });
            return "Object.fromEntries(" + serializeContainer(protoObject, protoEntries) + ")";
        }

        if (type === 'A') {
            return "Array.prototype.slice.call(" + serializeContainer(arrays[valueIndex], Object.assign({ length: arrays[valueIndex].length }, arrays[valueIndex])) + ")";
        }

        if (type === 'U') {
            return 'undefined'
        }

        if (type === 'I') {
            return infinities[valueIndex];
        }

        if (type === 'N') {
            return '-0';
        }

        if (type === 'B') {
            return "BigInt(\"" + bigInts[valueIndex] + "\")";
        }

        if (type === 'L') {
            var urlStr = urls[valueIndex].toString();
            if (typeof urlStr !== 'string') {
                throw new TypeError('URL.toString() must return a string');
            }
            return "new URL(" + serialize(urlStr, options) + ")";
        }

        var fn = functions[valueIndex];

        return serializeFunc(fn, options);
    });
}

module.exports = function (obj, options) {
    return serialize(obj, options, new Set());
};
