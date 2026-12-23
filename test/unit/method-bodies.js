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
