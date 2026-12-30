const { beforeEach, describe, it } = require('node:test');
const { deepStrictEqual, strictEqual, throws } = require('node:assert');

var serialize = require('../../');

describe('serialize( obj )', function () {
    it('should be a function', function () {
        strictEqual(typeof serialize, 'function');
    });

    describe('undefined', function () {
        it('should serialize `undefined` to a string', function () {
            strictEqual(typeof serialize(), 'string');
            strictEqual(serialize(), 'undefined');
            strictEqual(typeof serialize(undefined), 'string');
            strictEqual(serialize(undefined), 'undefined');
        });

        it('should deserialize "undefined" to `undefined`', function () {
            strictEqual(eval(serialize()), undefined);
            strictEqual(eval(serialize(undefined)), undefined);
        });
    });

    describe('null', function () {
        it('should serialize `null` to a string', function () {
            strictEqual(typeof serialize(null), 'string');
            strictEqual(serialize(null), 'null');
        });

        it('should deserialize "null" to `null`', function () {
            strictEqual(eval(serialize(null)), null);
        });
    });

    describe('JSON', function () {
        var data;

        beforeEach(function () {
            data = {
                str : 'string',
                num : 0,
                obj : {foo: 'foo'},
                arr : [1, 2, 3],
                bool: true,
                nil : null
            };
        });

        it('should serialize JSON to a JSON string', function () {
            deepStrictEqual(serialize(data), JSON.stringify(data));
        });

        it('should deserialize a JSON string to a JSON object', function () {
            deepStrictEqual(JSON.parse(serialize(data)), data);
        });

        it('should serialize weird whitespace characters correctly', function () {
            var ws = String.fromCharCode(8232);
            deepStrictEqual(eval(serialize(ws)), ws);
        });

        it('should serialize undefined correctly', function () {
            var obj;
            var str = '{"undef":undefined,"nest":{"undef":undefined}}';
            eval('obj = ' + str);
            deepStrictEqual(serialize(obj), str);
        });
    });

    describe('functions', function () {
        it('should serialize annonymous functions', function () {
            var fn = function () {};
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'function () {}');
        });

        it('should deserialize annonymous functions', function () {
            var fn; eval('fn = ' + serialize(function () {}));
            strictEqual(typeof fn, 'function');
        });

        it('should serialize named functions', function () {
            function fn() {}
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'function fn() {}');
        });

        it('should deserialize named functions', function () {
            var fn; eval('fn = ' + serialize(function fn() {}));
            strictEqual(typeof fn, 'function');
            strictEqual(fn.name, 'fn');
        });

        it('should serialize functions with arguments', function () {
            function fn(arg1, arg2) {}
            strictEqual(serialize(fn), 'function fn(arg1, arg2) {}');
        });

        it('should deserialize functions with arguments', function () {
            var fn; eval('fn = ' + serialize(function (arg1, arg2) {}));
            strictEqual(typeof fn, 'function');
            strictEqual(fn.length, 2);
        });

        it('should serialize functions with bodies', function () {
            function fn() { return true; }
            strictEqual(serialize(fn), 'function fn() { return true; }');
        });

        it('should deserialize functions with bodies', function () {
            var fn; eval('fn = ' + serialize(function () { return true; }));
            strictEqual(typeof fn, 'function');
            strictEqual(fn(), true);
        });

        it('should throw a TypeError when serializing native built-ins', function () {
            var err;
            strictEqual(Number.toString(), 'function Number() { [native code] }');
            try { serialize(Number); } catch (e) { err = e; }
            strictEqual(err instanceof TypeError, true);
        });

        it('should keep rejecting native built-ins after an earlier rejection', function () {
            // The native-code check must not carry `lastIndex` state between
            // calls, or every other native function would slip through.
            throws(function () { serialize(Math.max); }, TypeError);
            throws(function () { serialize(Math.min); }, TypeError);
            throws(function () { serialize(Math.max); }, TypeError);
        });

        it('should throw when serializing a function with a spoofed non-string toString()', function () {
            var fn = function () {};
            fn.toString = function () {
                return {
                    toString: function () { return 'function(){}'; }
                };
            };
            throws(function () { serialize({ fn: fn }); }, TypeError);
        });

        it('should throw when a spoofed toString() returns an object with its own replace()', function () {
            // Without a type check, `escapeFunctionBody()` would call this
            // object's `replace()`, which returns the payload unescaped.
            var fn = function () {};
            fn.toString = function () {
                return {
                    replace: function () { return this; },
                    toString: function () {
                        return 'function(){}</script><img src=x onerror=alert(1)>';
                    }
                };
            };
            throws(function () { serialize({ fn: fn }); }, TypeError);
        });

        it('should escape script close tags from a spoofed string toString()', function () {
            var fn = function () {};
            fn.toString = function () { return 'function(){}</script>'; };
            strictEqual(serialize({ fn: fn }).indexOf('</script>'), -1);
        });

        it('should serialize enhanced literal objects', function () {
            var obj = {
                foo() { return true; },
                *bar() { return true; }
            };

            deepStrictEqual(serialize(obj), '{"foo":function() { return true; },"bar":function*() { return true; }}');
        });

        it('should deserialize enhanced literal objects', function () {
            var obj;
            eval('obj = ' + serialize({ hello() { return true; } }));

            strictEqual(obj.hello(), true);
        });

        it('should serialize functions that contain dates', function () {
            function fn(arg1) {return new Date('2016-04-28T22:02:17.156Z')};
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'function fn(arg1) {return new Date(\'2016-04-28T22:02:17.156Z\')}');
        });

        it('should deserialize functions that contain dates', function () {
            var fn; eval('fn = ' + serialize(function () { return new Date('2016-04-28T22:02:17.156Z') }));
            strictEqual(typeof fn, 'function');
            strictEqual(fn().getTime(), new Date('2016-04-28T22:02:17.156Z').getTime());
        });

        it('should serialize functions that return other functions', function () {
            function fn() {return function(arg1) {return arg1 + 5}};
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'function fn() {return function(arg1) {return arg1 + 5}}');
        });

        it('should deserialize functions that return other functions', function () {
            var fn; eval('fn = ' + serialize(function () { return function(arg1) {return arg1 + 5} }));
            strictEqual(typeof fn, 'function');
            strictEqual(fn()(7), 12);
        });
    });

    describe('arrow-functions', function () {
        it('should serialize arrow functions', function () {
            var fn = () => {};
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), '() => {}');
        });

        it('should deserialize arrow functions', function () {
            var fn; eval('fn = ' + serialize(() => true));
            strictEqual(typeof fn, 'function');
            strictEqual(fn(), true);
        });

        it('should serialize arrow functions with one argument', function () {
            var fn = arg1 => {}
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'arg1 => {}');
        });

        it('should deserialize arrow functions with one argument', function () {
            var fn; eval('fn = ' + serialize(arg1 => {}));
            strictEqual(typeof fn, 'function');
            strictEqual(fn.length, 1);
        });

        it('should serialize arrow functions with multiple arguments', function () {
            var fn = (arg1, arg2) => {}
            strictEqual(serialize(fn), '(arg1, arg2) => {}');
        });

        it('should deserialize arrow functions with multiple arguments', function () {
            var fn; eval('fn = ' + serialize( (arg1, arg2) => {}));
            strictEqual(typeof fn, 'function');
            strictEqual(fn.length, 2);
        });

        it('should serialize arrow functions with bodies', function () {
            var fn = () => { return true; }
            strictEqual(serialize(fn), '() => { return true; }');
        });

        it('should deserialize arrow functions with bodies', function () {
            var fn; eval('fn = ' + serialize( () => { return true; }));
            strictEqual(typeof fn, 'function');
            strictEqual(fn(), true);
        });

        it('should serialize enhanced literal objects', function () {
            var obj = {
                foo: () => { return true; },
                bar: arg1 => { return true; },
                baz: (arg1, arg2) => { return true; }
            };

            strictEqual(serialize(obj), '{"foo":() => { return true; },"bar":arg1 => { return true; },"baz":(arg1, arg2) => { return true; }}');
        });

        it('should deserialize enhanced literal objects', function () {
            var obj;
            eval('obj = ' + serialize({                foo: () => { return true; },
                foo: () => { return true; },
                bar: arg1 => { return true; },
                baz: (arg1, arg2) => { return true; }
            }));

            strictEqual(obj.foo(), true);
            strictEqual(obj.bar('arg1'), true);
            strictEqual(obj.baz('arg1', 'arg1'), true);
        });

        it('should serialize arrow functions with added properties', function () {
            var fn = () => {};
            fn.property1 = 'a string'
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), '() => {}');
        });

        it('should deserialize arrow functions with added properties', function () {
            var fn; eval('fn = ' + serialize( () => { this.property1 = 'a string'; return 5 }));
            strictEqual(typeof fn, 'function');
            strictEqual(fn(), 5);
        });

        it('should serialize arrow functions that return other functions', function () {
            var fn = arg1 => { return arg2 => arg1 + arg2 };
            strictEqual(typeof serialize(fn), 'string');
            strictEqual(serialize(fn), 'arg1 => { return arg2 => arg1 + arg2 }');
        });

        it('should deserialize arrow functions that return other functions', function () {
            var fn; eval('fn = ' + serialize(arg1 => { return arg2 => arg1 + arg2 } ));
            strictEqual(typeof fn, 'function');
            strictEqual(fn(2)(3), 5);
        });
    });

    describe('regexps', function () {
        it('should serialize constructed regexps', function () {
            var re = new RegExp('asdf');
            strictEqual(typeof serialize(re), 'string');
            strictEqual(serialize(re), 'new RegExp("asdf", "")');
        });

        it('should deserialize constructed regexps', function () {
            var re = eval(serialize(new RegExp('asdf')));
            strictEqual(re instanceof RegExp, true);
            strictEqual(re.source, 'asdf');
        });

        it('should serialize literal regexps', function () {
            var re = /asdf/;
            strictEqual(typeof serialize(re), 'string');
            strictEqual(serialize(re), 'new RegExp("asdf", "")');
        });

        it('should deserialize literal regexps', function () {
            var re = eval(serialize(/asdf/));
            strictEqual(re instanceof RegExp, true);
            strictEqual(re.source, 'asdf');
        });

        it('should serialize regexps with flags', function () {
            var re = /^asdf$/gi;
            strictEqual(serialize(re), 'new RegExp("^asdf$", "gi")');
        });

        it('should deserialize regexps with flags', function () {
            var re = eval(serialize(/^asdf$/gi));
            strictEqual(re instanceof RegExp, true);
            strictEqual(re.global, true);
            strictEqual(re.ignoreCase, true);
            strictEqual(re.multiline, false);
        });

        it('should serialize regexps with escaped chars', function () {
            strictEqual(serialize(/\..*/), 'new RegExp("\\\\..*", "")');
            strictEqual(serialize(new RegExp('\\..*')), 'new RegExp("\\\\..*", "")');
        });

        it('should deserialize regexps with escaped chars', function () {
            var re = eval(serialize(/\..*/));
            strictEqual(re instanceof RegExp, true);
            strictEqual(re.source, '\\..*');
            re = eval(serialize(new RegExp('\\..*')));
            strictEqual(re instanceof RegExp, true);
            strictEqual(re.source, '\\..*');
        });

        it('should serialize dangerous regexps', function () {
            var re = /[<\/script><script>alert('xss')\/\/]/
            strictEqual(typeof serialize(re), 'string');
            strictEqual(serialize(re), 'new RegExp("[\\u003C\\\\\\u002Fscript\\u003E\\u003Cscript\\u003Ealert(\'xss\')\\\\\\u002F\\\\\\u002F]", "")');
        });

        it('should throw when serializing a spoofed RegExp with non-string source', function () {
            var fakeRe = Object.create(RegExp.prototype);
            Object.defineProperty(fakeRe, 'source', {
                enumerable: true,
                value: {
                    toString: function () {
                        global.__RE_SOURCE_EXECUTED__ = 'pwned-regexp';
                        return 'abc';
                    }
                }
            });
            Object.defineProperty(fakeRe, 'flags', { enumerable: true, value: '' });
            throws(function () { serialize({ re: fakeRe }); }, TypeError);
            strictEqual(global.__RE_SOURCE_EXECUTED__, undefined);
        });

        it('should throw when serializing a spoofed RegExp with non-string source via getter', function () {
            var fakeRegex = Object.create(RegExp.prototype);
            Object.defineProperty(fakeRegex, 'source', {
                get: function () {
                    return {
                        toString: function () {
                            global.__REGEXP_SOURCE_GETTER_EXECUTED__ = 'pwned';
                            return 'x';
                        }
                    };
                }
            });
            Object.defineProperty(fakeRegex, 'flags', {
                get: function () { return 'g'; }
            });
            throws(function () { serialize({ re: fakeRegex }); }, TypeError);
            strictEqual(global.__REGEXP_SOURCE_GETTER_EXECUTED__, undefined);
        });

        it('should sanitize RegExp.flags to prevent code injection', function () {
            // Object that passes instanceof RegExp with attacker-controlled .flags
            var fakeRegex = Object.create(RegExp.prototype);
            Object.defineProperty(fakeRegex, 'source', { get: function () { return 'x'; } });
            Object.defineProperty(fakeRegex, 'flags', {
                get: function () { return '"+(global.__INJECTED_FLAGS="pwned")+"'; }
            });
            fakeRegex.toJSON = function () { return '@placeholder'; };
            var output = serialize({ re: fakeRegex });
            // Malicious flags must be stripped; only valid flag chars allowed
            strictEqual(output.includes('__INJECTED_FLAGS'), false);
            strictEqual(output.includes('pwned'), false);
            var obj = eval('obj = ' + output);
            strictEqual(global.__INJECTED_FLAGS, undefined);
            delete global.__INJECTED_FLAGS;
        });
    });

    describe('dates', function () {
        it('should serialize dates', function () {
            var d = new Date('2016-04-28T22:02:17.156Z');
            strictEqual(typeof serialize(d), 'string');
            strictEqual(serialize(d), 'new Date("2016-04-28T22:02:17.156Z")');
            strictEqual(typeof serialize({t: [d]}), 'string');
            strictEqual(serialize({t: [d]}), '{"t":[new Date("2016-04-28T22:02:17.156Z")]}');
        });

        it('should deserialize a date', function () {
            var d = eval(serialize(new Date('2016-04-28T22:02:17.156Z')));
            strictEqual(d instanceof Date, true);
            strictEqual(d.toISOString(), '2016-04-28T22:02:17.156Z');
        });

        it('should serialize an invalid date', function () {
            var d = new Date(NaN);
            strictEqual(serialize(d), 'new Date(NaN)');
            strictEqual(serialize({t: [d]}), '{"t":[new Date(NaN)]}');
            strictEqual(serialize(new Map([['d', d]])), 'new Map([["d",new Date(NaN)]])');
        });

        it('should deserialize an invalid date', function () {
            var d = eval(serialize(new Date('not a date')));
            strictEqual(d instanceof Date, true);
            strictEqual(Number.isNaN(d.getTime()), true);
        });

        it('should deserialize a string that is not a valid date', function () {
            var d = eval(serialize('2016-04-28T25:02:17.156Z'));
            strictEqual(typeof d, 'string');
            strictEqual(d, '2016-04-28T25:02:17.156Z');
        });

        it('should serialize dates within objects', function () {
            var d = {foo: new Date('2016-04-28T22:02:17.156Z')};
            strictEqual(typeof serialize(d), 'string');
            strictEqual(serialize(d), '{"foo":new Date("2016-04-28T22:02:17.156Z")}');
            strictEqual(typeof serialize({t: [d]}), 'string');
            strictEqual(serialize({t: [d]}), '{"t":[{"foo":new Date("2016-04-28T22:02:17.156Z")}]}');
        });

        it('should reject invalid Date ISO string to prevent code injection', function () {
            var fakeDate = Object.create(Date.prototype);
            fakeDate.toISOString = function () { return '"+(global.__INJECTED_DATE="pwned")+"'; };
            fakeDate.toJSON = function () { return '2024-01-01'; };
            throws(function () {
                serialize({ d: fakeDate });
            }, TypeError);
            strictEqual(global.__INJECTED_DATE, undefined);
        });
    });

    describe('maps', function () {
        it('should serialize maps', function () {
            var regexKey = /.*/;
            var m = new Map([
                ['a', 123],
                [regexKey, 456],
                [Infinity, 789]
            ]);
            strictEqual(typeof serialize(m), 'string');
            strictEqual(serialize(m), 'new Map([["a",123],[new RegExp(".*", ""),456],[Infinity,789]])');
            strictEqual(typeof serialize({t: [m]}), 'string');
            strictEqual(serialize({t: [m]}), '{"t":[new Map([["a",123],[new RegExp(".*", ""),456],[Infinity,789]])]}');
        });

        it('should deserialize a map', function () {
            var m = eval(serialize(new Map([
                ['a', 123],
                [null, 456],
                [Infinity, 789]
            ])));
            strictEqual(m instanceof Map, true);
            strictEqual(m.get(null), 456);
        });
    });

    describe('sets', function () {
        it('should serialize sets', function () {
            var regex = /.*/;
            var m = new Set([
                'a',
                123,
                regex,
                Infinity
            ]);
            strictEqual(typeof serialize(m), 'string');
            strictEqual(serialize(m), 'new Set(["a",123,new RegExp(".*", ""),Infinity])');
            strictEqual(typeof serialize({t: [m]}), 'string');
            strictEqual(serialize({t: [m]}), '{"t":[new Set(["a",123,new RegExp(".*", ""),Infinity])]}');
        });

        it('should deserialize a set', function () {
            var m = eval(serialize(new Set([
                'a',
                123,
                null,
                Infinity
            ])));
            strictEqual(m instanceof Set, true);
            strictEqual(m.has(null), true);
        });
    });

    describe('array-like objects', function () {
        it('should not hang on array-like objects with large length', function () {
            var value = Object.create(Array.prototype);
            value[Symbol.toStringTag] = 'Array';
            Object.defineProperty(value, 'length', {
                value: Number.MAX_SAFE_INTEGER,
            });
            // Should serialize without hanging (treated as a plain object)
            var result = serialize(value);
            strictEqual(typeof result, 'string');
        });

        it('should not hang on Array subclass with overridden filter', function () {
            var arr = new (class extends Array {
                filter() {
                    while (true) {}
                }
            })();
            var result = serialize(arr);
            strictEqual(typeof result, 'string');
        });
    });

    describe('sparse arrays', function () {
        it('should serialize sparse arrays', function () {
            var a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
            delete a[0];
            a.length = 3;
            a[5] = "wat"
            strictEqual(typeof serialize(a), 'string');
            strictEqual(serialize(a), 'Array.prototype.slice.call({"1":2,"2":3,"5":"wat","length":6})');
            strictEqual(typeof serialize({t: [a]}), 'string');
            strictEqual(serialize({t: [a]}), '{"t":[Array.prototype.slice.call({"1":2,"2":3,"5":"wat","length":6})]}');
        });

        it('should deserialize a sparse array', function () {
            var a = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
            delete a[0];
            a.length = 3;
            a[5] = "wat"
            var b = eval(serialize(a));
            strictEqual(b instanceof Array, true);
            deepStrictEqual(b, [ , 2, 3, , , 'wat' ]);
        });
    });

    describe('Infinity', function () {
        it('should serialize Infinity', function () {
            strictEqual(serialize(Infinity), 'Infinity');
            strictEqual(typeof serialize({t: [Infinity]}), 'string');
            strictEqual(serialize({t: [Infinity]}), '{"t":[Infinity]}');
        });

        it('should deserialize Infinity', function () {
            var d = eval(serialize(Infinity));
            strictEqual(d, Infinity);
        });

        it('should serialize -Infinity', function () {
            strictEqual(serialize(-Infinity), '-Infinity');
            strictEqual(typeof serialize({t: [-Infinity]}), 'string');
            strictEqual(serialize({t: [-Infinity]}), '{"t":[-Infinity]}');
        });

        it('should deserialize -Infinity', function () {
            var d = eval(serialize(-Infinity));
            strictEqual(d, -Infinity);
        });
    });

    describe('NaN', function () {
        it('should serialize NaN', function () {
            strictEqual(serialize(NaN), 'NaN');
            strictEqual(typeof serialize({t: [NaN]}), 'string');
            strictEqual(serialize({t: [NaN]}), '{"t":[NaN]}');
            strictEqual(serialize(new Map([[NaN, 1]])), 'new Map([[NaN,1]])');
        });

        it('should deserialize NaN', function () {
            var d = eval(serialize(NaN));
            strictEqual(Number.isNaN(d), true);
            var o = eval('(' + serialize({t: [NaN]}) + ')');
            strictEqual(Number.isNaN(o.t[0]), true);
        });
    });

    describe('negative zero', function () {
        it('should serialize -0', function () {
            strictEqual(serialize(-0), '-0');
            strictEqual(serialize({ t: -0 }), '{"t":-0}');
            strictEqual(serialize({ t: [-0, 0] }), '{"t":[-0,0]}');
        });

        it('should deserialize -0', function () {
            var d = eval('(' + serialize(-0) + ')');
            strictEqual(Object.is(d, -0), true);
            var o = eval('(' + serialize({ t: -0 }) + ')');
            strictEqual(Object.is(o.t, -0), true);
            var a = eval('(' + serialize({ t: [-0, 0] }) + ')');
            strictEqual(Object.is(a.t[0], -0), true);
            strictEqual(Object.is(a.t[1], 0), true);
        });

        it('should not change the sign of regular zero', function () {
            strictEqual(serialize(0), '0');
            strictEqual(Object.is(eval(serialize(0)), 0), true);
        });
    });

    describe('BigInt', function () {
        it('should serialize BigInt', function () {
            var b = BigInt(9999);
            strictEqual(serialize(b), 'BigInt("9999")');
            strictEqual(typeof serialize({t: [b]}), 'string');
            strictEqual(serialize({t: [b]}), '{"t":[BigInt("9999")]}');
        });

        it('should serialize 0n', function () {
            var b = BigInt(0);
            strictEqual(serialize(b), 'BigInt("0")');
            strictEqual(typeof serialize({t: [b]}), 'string');
            strictEqual(serialize({t: [b]}), '{"t":[BigInt("0")]}');
        });

        it('should deserialize BigInt', function () {
            var d = eval(serialize(BigInt(9999)));
            strictEqual(typeof d, 'bigint');
            strictEqual(d.toString(), '9999');
        });

        it('should throw error for invalid bigint', function () {
            throws(() => serialize(BigInt('abc')), Error);
        });
    });

    describe('URL', function () {
        it('should serialize URL', function () {
            var u = new URL('https://x.com/')
            strictEqual(serialize(u), 'new URL("https:\\u002F\\u002Fx.com\\u002F")');
            strictEqual(typeof serialize({t: [u]}), 'string');
            strictEqual(serialize({t: [u]}), '{"t":[new URL("https:\\u002F\\u002Fx.com\\u002F")]}');
        });

        it('should deserialize URL', function () {
            var d = eval(serialize(new URL('https://x.com/')));
            strictEqual(d instanceof URL, true);
            strictEqual(d.toString(), 'https://x.com/');
        });

        it('should throw when serializing a spoofed URL with non-string toString()', function () {
            var fakeUrl = Object.create(URL.prototype);
            fakeUrl.toString = function () {
                return {
                    toString: function () {
                        return 'https://example.com/';
                    }
                };
            };
            throws(function () { serialize({ url: fakeUrl }); }, TypeError);
        });
    });

    describe('errors', function () {
        it('should serialize Error', function () {
            strictEqual(serialize(new Error('message')), 'new Error("message")');
            strictEqual(serialize({error: new Error('message')}), '{"error":new Error("message")}');
        });

        it('should deserialize Error', function () {
            var err = eval(serialize(new Error('message')));
            strictEqual(err instanceof Error, true);
            strictEqual(err.name, 'Error');
            strictEqual(err.message, 'message');
        });

        it('should restore the name of Error subclasses', function () {
            strictEqual(serialize(new TypeError('invalid')), 'Object.assign(new Error("invalid"), {"name":"TypeError"})');
            var err = eval(serialize(new TypeError('invalid')));
            strictEqual(err instanceof Error, true);
            strictEqual(err.name, 'TypeError');
            strictEqual(err.message, 'invalid');
        });

        it('should serialize an Error with a custom name', function () {
            var error = new Error('message');
            error.name = 'CustomError';
            strictEqual(serialize(error), 'Object.assign(new Error("message"), {"name":"CustomError"})');
            var err = eval(serialize(error));
            strictEqual(err.name, 'CustomError');
            strictEqual(err.message, 'message');
        });

        it('should serialize special characters in Error message', function () {
            var message = 'line 1\n"quoted" \\ slash';
            var err = eval(serialize(new Error(message)));
            strictEqual(err.message, message);
        });

        it('should escape unsafe HTML characters in Error message and name', function () {
            var error = new Error('</script><script>alert(1)</script>');
            error.name = '"><img src=x onerror=alert(1)>';
            var serialized = serialize(error);
            strictEqual(serialized.includes('</script>'), false);
            strictEqual(serialized.includes('<img'), false);
            var err = eval(serialized);
            strictEqual(err.message, error.message);
            strictEqual(err.name, error.name);
        });

        it('should throw when serializing a spoofed Error with a non-string message', function () {
            var error = new Error('message');
            error.message = {toString: function () { return 'spoofed'; }};
            throws(function () { serialize(error); }, TypeError);
        });

        it('should throw when serializing a spoofed Error with a non-string name', function () {
            var error = new Error('message');
            error.name = {toString: function () { return 'spoofed'; }};
            throws(function () { serialize(error); }, TypeError);
        });
    });

    describe('XSS', function () {
        it('should encode unsafe HTML chars to Unicode', function () {
            strictEqual(serialize('</script>'), '"\\u003C\\u002Fscript\\u003E"');
            strictEqual(JSON.parse(serialize('</script>')), '</script>');
            strictEqual(eval(serialize('</script>')), '</script>');
            strictEqual(serialize(new URL('x:</script>')), 'new URL("x:\\u003C\\u002Fscript\\u003E")');
            strictEqual(eval(serialize(new URL('x:</script>'))).href, 'x:</script>');
        });

        it('should encode unsafe HTML chars in function bodies', function () {
            function fn() { return '</script>'; }
            var serialized = serialize(fn);
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), true);
            strictEqual(serialized.includes('</script>'), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized, 'function');
            strictEqual(deserialized(), '</script>');
        });

        it('should encode mixed-case and delimiter variants in function bodies', function () {
            // These escapes create actual LF, CR, and FF characters in each
            // returned value. Serialization must keep the source safe and
            // preserve those values after deserialization.
            var payloads = [
                '</sCrIpT>',
                '</script/x>',
                '</script\n>',
                '</script\r>',
                '</script\f>'
            ];

            payloads.forEach(function (payload) {
                var fn = new Function('return ' + JSON.stringify(payload));
                var serialized = serialize(fn);

                strictEqual(CLOSES_SCRIPT.test(serialized), false);

                var deserialized; eval('deserialized = ' + serialized);
                strictEqual(deserialized(), payload);
            });
        });

        // A `</script` only ends the script element when the next character
        // is one the HTML tokenizer accepts as ending the tag name. Followed
        // by anything else it is emitted as text, so that is what must be
        // absent from the output -- not every literal `</script` substring.
        var CLOSES_SCRIPT = /<\/script[\t\n\f\r \/>]/i;

        it('should not leak a second script close tag swallowed by the first match (PSECBUGS-117112)', function () {
            // `x</script=+/` parses as `x < /script=+/` (a comparison against
            // a regex literal), so `</script` appears in plain-code position
            // with no `>` after it until the one inside the later string. The
            // first regex alternative used to match across that whole span in
            // one go, emitting the inner `</script>` raw.
            var src = "function f(x){ return x</script=+/ + '</script><img src=x onerror=alert(1)>' }";
            var fn = new Function('return ' + src)();
            var serialized = serialize({ h: fn });

            strictEqual(CLOSES_SCRIPT.test(serialized), false);
            // The inner tag is inside a string literal, so it unicode-escapes.
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), true);
        });

        it('should escape a script close tag at the very end of a function body (PSECBUGS-118415)', function () {
            // Each body is escaped on its own, so one ending in a bare
            // `</script` can't see the newline the `space` option emits right
            // after it, and a later value can then supply the closing `>`.
            var f = function () {};
            f.toString = function () { return 'function f(){ return 1 }//</script'; };
            var g = function () {};
            g.toString = function () { return 'function g(x){ return x } > <img src=x onerror=alert(1)>'; };
            var serialized = serialize({ a: { f: f }, g: g }, { space: 2 });

            strictEqual(CLOSES_SCRIPT.test(serialized), false);
            // Inside the line comment, so it unicode-escapes.
            strictEqual(serialized.includes('//\\u003C\\u002Fscript\n'), true);
        });

        it('should neutralize a script close tag ending a function body in code position', function () {
            var fn = function () {};
            fn.toString = function () { return 'function f(x){ return x }</script'; };
            var serialized = serialize([fn], { space: 2 });

            strictEqual(CLOSES_SCRIPT.test(serialized), false);
            strictEqual(serialized.includes('}< /script\n'), true);
        });

        it('should escape every script close tag when several appear in one function', function () {
            var src = "function f(x){ return x</script=+/ + '</script>' + '</script>' + '</script >' }";
            var fn = new Function('return ' + src)();
            var serialized = serialize({ h: fn });

            strictEqual(CLOSES_SCRIPT.test(serialized), false);
        });

        it('should not let a script close tag straddle plain code and a string', function () {
            // The `</script` in code position and the one in the string must
            // be classified separately, since only the latter can safely be
            // rewritten as unicode escapes.
            var src = "function f(x){ return x</script/ + '</script>' }";
            var fn = new Function('return ' + src)();
            var serialized = serialize({ h: fn });

            strictEqual(CLOSES_SCRIPT.test(serialized), false);
            // Code position: neutralized with a space, which parses the same.
            strictEqual(serialized.includes('< /script/'), true);
            // String position: unicode-escaped, preserving the runtime value.
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), true);
        });

        it('should encode unsafe HTML chars in arrow function bodies', function () {
            var fn = () => { return '</script>'; };
            var serialized = serialize(fn);
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), true);
            strictEqual(serialized.includes('</script>'), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized, 'function');
            strictEqual(deserialized(), '</script>');
        });

        it('should encode unsafe HTML chars in enhanced literal object methods', function () {
            var obj = {
                fn() { return '</script>'; }
            };
            var serialized = serialize(obj);
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), true);
            strictEqual(serialized.includes('</script>'), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(deserialized.fn(), '</script>');
        });

        it('should not escape function bodies when unsafe option is true', function () {
            function fn() { return '</script>'; }
            var serialized = serialize(fn, {unsafe: true});
            strictEqual(serialized.includes('</script>'), true);
            strictEqual(serialized.includes('\\u003C\\u002Fscript\\u003E'), false);
        });

        it('should encode </script > with space before >', function () {
            function fn() { return '</script >'; }
            var serialized = serialize(fn);
            strictEqual(serialized.includes('\\u003C\\u002Fscript'), true);
            strictEqual(serialized.includes('</script '), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized, 'function');
            strictEqual(deserialized(), '</script >');
        });

        it('should encode </script foo> with attributes', function () {
            function fn() { return '</script foo>'; }
            var serialized = serialize(fn);
            strictEqual(serialized.includes('\\u003C\\u002Fscript'), true);
            strictEqual(serialized.includes('</script '), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized, 'function');
            strictEqual(deserialized(), '</script foo>');
        });

        it('should encode </script with tab before >', function () {
            function fn() { return '</script\t>'; }
            var serialized = serialize(fn);
            strictEqual(serialized.includes('\\u003C\\u002Fscript'), true);
            strictEqual(serialized.includes('</script'), false);
            // Verify the function still works after deserialization
            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized, 'function');
            strictEqual(deserialized(), '</script\t>');
        });

        it('should encode split script-closing payload across function bodies', function () {
            var serialized = serialize({
                a: function () { /* </script */ },
                b: function () { /* > <img src=x onerror=alert(1)> */ }
            });

            strictEqual(serialized.includes('</script'), false);
            strictEqual(serialized.includes('\\u003C\\u002Fscript'), true);

            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(typeof deserialized.a, 'function');
            strictEqual(typeof deserialized.b, 'function');
        });

        it('should not corrupt `<` used as a comparison operator followed by a regex literal', function () {
            // `</script` here is not an HTML closing tag: it's the token
            // sequence `<` (less-than) followed by the regex literal
            // `/script/`. Naively unicode-escaping `<` and `/` in this
            // context produces invalid JavaScript syntax.
            function fn(x) { return x</script/.test(x); }
            var serialized = serialize(fn);

            var deserialized;
            eval('deserialized = ' + serialized); // must not throw a SyntaxError
            strictEqual(typeof deserialized, 'function');
            // Behavior must be identical to the original function.
            strictEqual(deserialized('script'), fn('script'));
            strictEqual(deserialized('other'), fn('other'));
        });

        it('should not let a quote inside a regex literal misalign a later string literal', function () {
            // The quote in `/'/` must not be mistaken for the start of a
            // string; otherwise the real string below is misidentified and
            // its `</script ` payload is left unescaped as plain code.
            function fn(x) { return /'/.test(x) ? '</script ' : 'ok'; }
            var serialized = serialize(fn);

            strictEqual(/<\/script[\t\n\f\r \/>]/i.test(serialized), false);

            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(deserialized("'"), fn("'"));
            strictEqual(deserialized('x'), fn('x'));
        });

        it('should not let a `/` inside a regex character class end the regex literal early', function () {
            // `/` inside `[...]` doesn't need to be escaped and doesn't
            // terminate the regex literal. If it were mistaken for the
            // closing delimiter, the real string literal that follows would
            // be misidentified and its `</script ` payload left unescaped.
            function fn(x) { return /[/']/.test(x) ? '</script ' : 'ok'; }
            var serialized = serialize(fn);

            strictEqual(/<\/script[\t\n\f\r \/>]/i.test(serialized), false);

            var deserialized; eval('deserialized = ' + serialized);
            strictEqual(deserialized("'"), fn("'"));
            strictEqual(deserialized('/'), fn('/'));
            strictEqual(deserialized('x'), fn('x'));
        });
    });

    describe('options', function () {
        it('should accept options as the second argument', function () {
            strictEqual(serialize('foo', {}), '"foo"');
        });

        it('should accept a `space` option', function () {
            strictEqual(serialize([1], {space: 0}), '[1]');
            strictEqual(serialize([1], {space: ''}), '[1]');
            strictEqual(serialize([1], {space: undefined}), '[1]');
            strictEqual(serialize([1], {space: null}), '[1]');
            strictEqual(serialize([1], {space: false}), '[1]');

            strictEqual(serialize([1], {space: 1}), '[\n 1\n]');
            strictEqual(serialize([1], {space: ' '}), '[\n 1\n]');
            strictEqual(serialize([1], {space: 2}), '[\n  1\n]');
        });

        it('should accept a `isJSON` option', function () {
            strictEqual(serialize('foo', {isJSON: true}), '"foo"');
            strictEqual(serialize('foo', {isJSON: false}), '"foo"');

            function fn() { return true; }

            strictEqual(serialize(fn), 'function fn() { return true; }');
            strictEqual(serialize(fn, {isJSON: false}), 'function fn() { return true; }');

            strictEqual(serialize(fn, {isJSON: true}), 'undefined');
            strictEqual(serialize([1], {isJSON: true, space: 2}), '[\n  1\n]');
        });

        it('should accept a `unsafe` option', function () {
            strictEqual(serialize('foo', {unsafe: true}), '"foo"');
            strictEqual(serialize('foo', {unsafe: false}), '"foo"');

            function fn() { return true; }

            strictEqual(serialize(fn), 'function fn() { return true; }');
            strictEqual(serialize(fn, {unsafe: false}), 'function fn() { return true; }');
            strictEqual(serialize(fn, {unsafe: undefined}), 'function fn() { return true; }');
            strictEqual(serialize(fn, {unsafe: "true"}), 'function fn() { return true; }');

            strictEqual(serialize(fn, {unsafe: true}), 'function fn() { return true; }');
            strictEqual(serialize(["1"], {unsafe: false, space: 2}), '[\n  "1"\n]');
            strictEqual(serialize(["1"], {unsafe: true, space: 2}), '[\n  "1"\n]');
            strictEqual(serialize(["<"], {space: 2}), '[\n  "\\u003C"\n]');
            strictEqual(serialize(["<"], {unsafe: true, space: 2}), '[\n  "<"\n]');
        });

        it("should accept a `ignoreFunction` option", function() {
            function fn() { return true; }
            var obj = {
                fn: fn,
                fn_arrow: () => {
                    return true;
                }
            };            
            var obj2 = {
                num: 123,
                str: 'str',
                fn: fn
            }
            // case 1. Pass function to serialize
            strictEqual(serialize(fn, { ignoreFunction: true }), 'undefined');
            // case 2. Pass function(arrow) in object to serialze
            strictEqual(serialize(obj, { ignoreFunction: true }), '{}');
            // case 3. Other features should work
            strictEqual(serialize(obj2, { ignoreFunction: true }), 
              '{"num":123,"str":"str"}'
            );
        });

        it('should ignore options inherited from `Object.prototype`', function () {
            var value = {
                html: '</script><img src=x onerror=alert(1)>',
                fn: function () { return '</script>'; },
                map: new Map([['html', '</script>']])
            };
            var expected = serialize(value);
            var expectedWithSpace = serialize(value, 2);

            try {
                Object.prototype.unsafe = true;
                Object.prototype.isJSON = true;
                Object.prototype.ignoreFunction = true;
                Object.prototype.space = 2;

                strictEqual(serialize(value), expected);
                strictEqual(serialize(value, {}), expected);
                strictEqual(serialize(value, true), expected);
                strictEqual(serialize(value, 2), expectedWithSpace);
            } finally {
                delete Object.prototype.unsafe;
                delete Object.prototype.isJSON;
                delete Object.prototype.ignoreFunction;
                delete Object.prototype.space;
            }
        });
    });

    describe('ignoring functions without changing the input', function () {
        it('should preserve function properties in nested input objects', function () {
            var fn = function () {};
            var obj = {nested: {fn: fn, value: 1}};
            strictEqual(serialize(obj, {ignoreFunction: true}), '{"nested":{"value":1}}');
            strictEqual(obj.nested.fn, fn);
        });

        it('should accept frozen objects containing functions', function () {
            var obj = Object.freeze({fn: function () {}, value: 1});
            strictEqual(serialize(obj, {ignoreFunction: true}), '{"value":1}');
        });

        it('should replace array functions with null without deleting elements', function () {
            var fn = function () {};
            var values = [fn, 1];
            strictEqual(serialize(values, {ignoreFunction: true}), '[null,1]');
            strictEqual(values[0], fn);
        });
    });

    describe('backwards-compatability', function () {
        it('should accept `space` as the second argument', function () {
            strictEqual(serialize([1], 0), '[1]');
            strictEqual(serialize([1], ''), '[1]');
            strictEqual(serialize([1], undefined), '[1]');
            strictEqual(serialize([1], null), '[1]');
            strictEqual(serialize([1], false), '[1]');

            strictEqual(serialize([1], 1), '[\n 1\n]');
            strictEqual(serialize([1], ' '), '[\n 1\n]');
            strictEqual(serialize([1], 2), '[\n  1\n]');
        });
    });

    describe('placeholders', function() {
        it('should not be replaced within string literals', function () {
            // Since we made the UID deterministic this should always be the placeholder
            var fakePlaceholder = '"@__R-0000000000000000-0__@';
            var serialized = serialize({bar: /1/i, foo: fakePlaceholder}, {uid: 'foo'});
            var obj = eval('(' + serialized + ')');
            strictEqual(typeof obj, 'object');
            strictEqual(typeof obj.foo, 'string');
            strictEqual(obj.foo, fakePlaceholder);
        });
    });

    describe('function source scanning', function () {
        // A hostile toString() lets the attacker pick the function source.
        function withSource(src) {
            var fn = function () {};
            fn.toString = function () { return src; };
            return fn;
        }

        function assertLinear(src) {
            var start = Date.now();
            serialize(withSource(src));
            strictEqual(Date.now() - start < 1000, true);
        }

        it('should not backtrack catastrophically on adjacent comments after async', function () {
            assertLinear('async' + ' /**/'.repeat(5000) + ' x');
            assertLinear('async' + ' /**/'.repeat(5000) + ' x => 1');
        });

        it('should not backtrack catastrophically on an unclosed regex followed by brackets', function () {
            assertLinear('function f(b){ return / ' + 'b[0]+'.repeat(5000) + ' }');
            assertLinear('function f(){ x = ' + '/['.repeat(50000));
        });

        it('should not be quadratic on many parentheses or arrows', function () {
            assertLinear('(' + ') '.repeat(50000));
            assertLinear('(a)' + ' '.repeat(50000) + '=> 1 ' + '(x)'.repeat(10000));
        });

        it('should still recognize functions with comments in the async prefix', function () {
            var fn = eval('(' + serialize({ f: withSource('async /* a */ /* b */ function () { return 1 }') }) + ')').f;
            strictEqual(fn.constructor.name, 'AsyncFunction');
            strictEqual(eval('(' + serialize({ f: withSource('async /**/ x => x') }) + ')').f(1) instanceof Promise, true);
        });

        it('should escape script close tags inside nested template literals', function () {
            var fn = function () { return `a ${`b </script> d`} c`; };
            var serialized = serialize(fn);

            strictEqual(CLOSES_SCRIPT_TAG.test(serialized), false);
            strictEqual(eval('(' + serialized + ')')(), 'a b </script> d c');
        });

        var CLOSES_SCRIPT_TAG = /<\/script[\t\n\f\r \/>]/i;

        it('should escape script close tags in a substitution and in its surrounding template', function () {
            var fn = withSource('function () { return `</script ${ 1 </script/ 2 } </script >` }');
            var serialized = serialize(fn);

            strictEqual(CLOSES_SCRIPT_TAG.test(serialized), false);
            strictEqual(serialized.includes('${ 1 < /script/ 2 }'), true);
        });

        it('should escape <!-- in strings, templates, regexes, and comments', function () {
            [
                "function () { return '<!--<script>' }",
                'function () { return `<!--<script>${1}` }',
                'function () { return /<!--<script>/ }',
                'function () { /*<!--<script>*/ }',
                'function () { // <!--<script>\n }'
            ].forEach(function (src) {
                var serialized = serialize(withSource(src));
                strictEqual(serialized.includes('<!--'), false);
                strictEqual(serialized.includes('\\u003C!--'), true);
            });
        });

        it('should preserve the value of a string containing <!--', function () {
            var fn = function () { return '<!--<script>'; };
            strictEqual(eval('(' + serialize(fn) + ')')(), '<!--<script>');
        });

        it('should throw for <!-- in code position', function () {
            throws(function () {
                serialize(withSource('function (a, b) { return a<!--b }'));
            }, TypeError);
        });

        it('should allow <!-- when the unsafe option is true', function () {
            var serialized = serialize(withSource('function () { /*<!--<script>*/ }'), { unsafe: true });
            strictEqual(serialized.includes('<!--<script>'), true);
        });
    });

    describe('own __proto__ keys', function () {
        it('should restore an own __proto__ property instead of setting the prototype', function () {
            var input = JSON.parse('{"user":{"name":"x","__proto__":{"isAdmin":true}}}');
            var output = eval('(' + serialize(input) + ')');

            strictEqual(Object.prototype.hasOwnProperty.call(output.user, '__proto__'), true);
            strictEqual(Object.getPrototypeOf(output.user), Object.prototype);
            strictEqual(output.user.isAdmin, undefined);
            deepStrictEqual(Object.keys(output.user), ['name', '__proto__']);
            deepStrictEqual(Object.getOwnPropertyDescriptor(output.user, '__proto__').value, { isAdmin: true });
        });

        it('should handle a root object, nesting, the space option, and other special values', function () {
            var input = JSON.parse('{"__proto__":{"__proto__":{"a":1},"b":2},"c":3}');
            input.d = /x/g;
            input.e = function () { return 1; };
            var output = eval('(' + serialize(input, { space: 2 }) + ')');
            var own = Object.getOwnPropertyDescriptor(output, '__proto__').value;

            strictEqual(Object.getPrototypeOf(output), Object.prototype);
            strictEqual(Object.getPrototypeOf(own), Object.prototype);
            strictEqual(Object.getOwnPropertyDescriptor(own, '__proto__').value.a, 1);
            strictEqual(output.c, 3);
            strictEqual(output.d.source, 'x');
            strictEqual(output.e(), 1);
        });

        it('should restore an own __proto__ property with isJSON', function () {
            var input = JSON.parse('{"user":{"name":"x","__proto__":{"isAdmin":true,"n":{"__proto__":null}}},"s":"__proto__"}');

            [undefined, 2].forEach(function (space) {
                var output = eval('(' + serialize(input, { isJSON: true, space: space }) + ')');

                strictEqual(Object.getPrototypeOf(output.user), Object.prototype);
                strictEqual(output.user.isAdmin, undefined);
                deepStrictEqual(Object.keys(output.user), ['name', '__proto__']);
                strictEqual(Object.getPrototypeOf(Object.getOwnPropertyDescriptor(output.user, '__proto__').value.n), Object.prototype);
                strictEqual(output.s, '__proto__');
            });
        });

        it('should keep isJSON output as plain JSON without an own __proto__ key', function () {
            strictEqual(serialize({ a: '__proto__', b: [1] }, { isJSON: true }), '{"a":"__proto__","b":[1]}');
        });

        it('should not change how other values are serialized with isJSON', function () {
            var input = { d: new Date(0), u: undefined, f: function () {}, p: JSON.parse('{"__proto__":1}') };

            strictEqual(serialize(input, { isJSON: true }), '{"d":"1970-01-01T00:00:00.000Z","p":Object.fromEntries([["__proto__",1]])}');
        });

        it('should omit values JSON would omit from an object with an own __proto__ key', function () {
            var input = JSON.parse('{"__proto__":1}');
            input.f = function () {};
            input.s = Symbol('x');

            strictEqual(serialize(input, { ignoreFunction: true }), 'Object.fromEntries([["__proto__",1]])');
            strictEqual(serialize(input, { isJSON: true }), 'Object.fromEntries([["__proto__",1]])');
        });
    });

    describe('hostile Map and Set', function () {
        it('should not call an overridden entries() or values()', function () {
            var map = new Map([['a', 1]]);
            map.entries = function* () { while (true) { yield ['x', 1]; } };
            var set = new Set([1, 2]);
            set.values = function* () { while (true) { yield 1; } };

            strictEqual(serialize({ map: map, set: set }), '{"map":new Map([["a",1]]),"set":new Set([1,2])}');
        });

        it('should not depend on a polluted Map.prototype.entries', function () {
            var original = Map.prototype.entries;
            Map.prototype.entries = function* () { while (true) { yield [1, 1]; } };
            try {
                strictEqual(serialize(new Map([['k', 'v']])), 'new Map([["k","v"]])');
            } finally {
                Map.prototype.entries = original;
            }
        });
    });

});
