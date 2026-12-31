const { describe, it } = require('node:test');
const { strictEqual } = require('node:assert');
const serialize = require('../../');

describe('method bodies containing other functions', function () {
    it('round trips a method containing an arrow with destructured parameters', function () {
        const input = {
            method() {
                const nested = ({ value }) => value;
                return nested({ value: 42 });
            }
        };
        const output = eval('(' + serialize(input) + ')');
        strictEqual(output.method(), 42);
    });

    it('round trips a method containing a function declaration', function () {
        const input = {
            method() {
                function nested() { return 42; }
                return nested();
            }
        };
        const output = eval('(' + serialize(input) + ')');
        strictEqual(output.method(), 42);
    });

    it('preserves async methods containing arrows', async function () {
        const input = {
            async method() {
                const nested = () => 42;
                return nested();
            }
        };
        const output = eval('(' + serialize(input) + ')');
        strictEqual(await output.method(), 42);
    });

    it('preserves generator methods containing arrows', function () {
        const input = {
            *method() {
                const nested = () => 42;
                yield nested();
            }
        };
        const output = eval('(' + serialize(input) + ')');
        strictEqual(output.method().next().value, 42);
    });
});


describe('outer function signatures', function () {
    it('round trips a class with a nested arrow', function () {
        class A { method() { return value => value; } }
        const output = eval('(' + serialize({ A }) + ')');
        strictEqual(new output.A().method()(42), 42);
        strictEqual(output.A.toString(), A.toString());
    });

    it('round trips a class without nested functions', function () {
        class A { method() { return 42; } }
        const output = eval('(' + serialize({ A }) + ')');
        strictEqual(new output.A().method(), 42);
        strictEqual(output.A.toString(), A.toString());
    });

    it('converts methods whose name starts with class or function', function () {
        const input = {
            class$() { return 1; },
            function$() { return 2; },
            async function$async() { return 3; },
            *function$generator() { yield 4; },
            classé() { return 5; },
            functioné() { return 6; },
            class\u0041() { return 7; }
        };
        const output = eval('(' + serialize(input) + ')');
        for (const name of Object.keys(input)) {
            strictEqual(output[name].constructor, input[name].constructor, name);
        }
        strictEqual(output.class$(), 1);
        strictEqual(output.function$(), 2);
        strictEqual(output.function$generator().next().value, 4);
        strictEqual(output.classé(), 5);
        strictEqual(output.functioné(), 6);
        strictEqual(output.classA(), 7);
    });

    it('round trips a function or class followed by a non-ASCII space', function () {
        strictEqual(eval('(' + serialize(eval('(function\u00A0f() { return 1; })')) + ')')(), 1);
        strictEqual(new (eval('(' + serialize(eval('(class\u00A0A { m() { return 2; } })')) + ')'))().m(), 2);
    });

    it('still converts concise methods named class', function () {
        const input = { class () { return 42; } };
        const output = eval('(' + serialize(input) + ')');
        strictEqual(output.class(), 42);
    });

    it('preserves async signatures with comments instead of spaces', async function () {
        for (const fn of [async/**/function () { return 42; }, async/**/() => 42]) {
            const output = eval('(' + serialize(fn) + ')');
            strictEqual(await output(), 42);
            strictEqual(output.constructor.name, 'AsyncFunction');
        }
    });

    it('preserves arrows whose default arguments contain functions', function () {
        const fn = (callback = function () { return 42; }) => callback();
        const output = eval('(' + serialize(fn) + ')');
        strictEqual(output(), 42);
    });
});

describe('methods named async and async generators', function () {
    function roundTrip(fn) {
        return eval('(' + serialize({ fn }) + ')').fn;
    }

    it('round trips a method named async', function () {
        strictEqual(roundTrip({ async(a) { return a; } }.async)(1), 1);
        strictEqual(roundTrip({ async (a) { return [a].map((b) => b)[0]; } }.async)(1), 1);
        strictEqual(roundTrip({ async(a, b = (c) => c) { return b(a); } }.async)(1), 1);
        strictEqual(roundTrip({ async(a = ')') { return a; } }.async)(), ')');
    });

    it('round trips an async method named async', async function () {
        const output = roundTrip({ async async(a) { return a; } }.async)(1);
        strictEqual(output instanceof Promise, true);
        strictEqual(await output, 1);
    });

    it('round trips a generator named async', function () {
        strictEqual(roundTrip({ *async(a) { yield a; } }.async)(1).next().value, 1);
        strictEqual(roundTrip({ * async(a) { yield a; } }.async)(1).next().value, 1);
    });

    it('does not make accessors named async asynchronous', function () {
        const { get, set } = Object.getOwnPropertyDescriptor({
            get async() { return 1; },
            set async(value) { this.value = value; }
        }, 'async');
        const target = {};
        strictEqual(roundTrip(get)(), 1);
        strictEqual(roundTrip(set).call(target, 1), undefined);
        strictEqual(target.value, 1);
    });

    it('keeps async generators async', async function () {
        const methods = [
            { async*gen(a) { yield a; } }.gen,
            { async* gen(a) { yield a; } }.gen,
            { async *gen(a) { yield a; } }.gen,
            { async * gen(a) { yield a; } }.gen,
            { async *async(a) { yield a; } }.async,
            { async * async(a) { yield a; } }.async
        ];
        for (const method of methods) {
            const next = roundTrip(method)(1).next();
            strictEqual(next instanceof Promise, true, method.toString());
            strictEqual((await next).value, 1);
        }
    });

    it('leaves async arrow functions unchanged', async function () {
        const arrows = [
            async(a) => a,
            async (a) => { return a; },
            async(a, b = (c) => c) => b(a),
            async a => a
        ];
        for (const arrow of arrows) {
            strictEqual(serialize(arrow), arrow.toString());
            strictEqual(await roundTrip(arrow)(1), 1);
        }
    });

    it('does not mistake slashes in async arrow parameters for the end of them', async function () {
        const arrows = [
            async (a = {} / 1, b = c => "/){") => a,
            async (a = (4) / 2, b = c => "/){") => a,
            async (a = [4] / 2, b = c => "/){") => a,
            async (a = {}, b = /[)]{/, c = "/){") => a,
            async (a = () => {}, b = (c = d => "){") => c) => { return a; }
        ];
        for (const arrow of arrows) {
            strictEqual(serialize(arrow), arrow.toString());
            strictEqual(await roundTrip(arrow)(1), 1);
        }
    });

    it('tells an async arrow named async from a method named async', async function () {
        const arrow = { async: async(a) => a }.async;
        strictEqual(arrow.name, 'async');
        strictEqual(serialize(arrow), arrow.toString());
        strictEqual(await roundTrip(arrow)(1), 1);
    });

    it('leaves a function whose toString returns an async arrow unchanged', function () {
        const wrapped = function () {};
        wrapped.toString = () => 'async(a) => a';
        strictEqual(serialize(wrapped), 'async(a) => a');
    });

    it('round trips a method named async with slashes in its parameters', function () {
        strictEqual(roundTrip({ async(a = {} / 1, b = c => "/) =>") { return a; } }.async)(1), 1);
        strictEqual(roundTrip({ async(a = (4) / 2, b = /[)]/) { return a; } }.async)(), 2);
    });
});

describe('text in a method name or comment', function () {
    const name = "(){},z:(globalThis.MARK=1)})//=>*";

    function roundTrip(fn) {
        return eval('(' + serialize({ fn }) + ')').fn;
    }

    function check(methods) {
        for (const method of methods) {
            delete globalThis.MARK;
            const output = roundTrip(method);
            strictEqual(globalThis.MARK, undefined, method.toString());
            strictEqual(output.constructor, method.constructor, method.toString());
        }
    }

    it('does not become code', function () {
        check([
            { [name](a) { return a; } }[name],
            { "(){},z:(globalThis.MARK=1)})//=>*"(a) { return a; } }[name],
            { async "(){},z:(globalThis.MARK=1)})//=>*"(a) { return a; } }[name],
            { *"(){},z:(globalThis.MARK=1)})//=>*"(a) { yield a; } }[name],
            { ["(){},z:(globalThis.MARK=1)})//=>*"](a) { return a; } }[name],
            { [`(){},z:(globalThis.MARK=1)})//=>*`](a) { return a; } }[name],
            { [String("(){},z:(globalThis.MARK=1)})//=>*")](a) { return a; } }[name],
            (class { static "(){},z:(globalThis.MARK=1)})//=>*"(a) { return a; } })[name],
            Object.getOwnPropertyDescriptor({ get "(){},z:(globalThis.MARK=1)})//=>*"() { return 1; } }, name).get,
            { m/*(){},z:(globalThis.MARK=1)})//*/(a) { return a; } }.m
        ]);
    });

    it('leaves an arrow function with a comment after its parameter unchanged', function () {
        const spaced = a /* (c) */ => String(a);
        const glued = a/* c */=>String(a);
        strictEqual(serialize(spaced), spaced.toString());
        strictEqual(serialize(glued), glued.toString());
    });

    it('does not change the kind of function', function () {
        check([
            { "a*b"(a) { return a; } }['a*b'],
            { "x async y"(a) { return a; } }['x async y'],
            { async"x"(a) { return a; } }.x,
            { async["x"](a) { return a; } }.x,
            { async*"x"(a) { yield a; } }.x,
            { m /* async * */ (a) { return a; } }.m
        ]);
    });
});
