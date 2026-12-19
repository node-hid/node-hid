const { describe, it } = require("node:test");
const assert = require("node:assert");

const HID = require("../..");
const blink1 = require("../helpers/blink1-protocol");

const BOOT_KEYBOARD = [
    0x05, 0x01, 0x09, 0x06, 0xa1, 0x01, 0x05, 0x07, 0x19, 0xe0, 0x29, 0xe7, 0x15, 0x00, 0x25, 0x01,
    0x75, 0x01, 0x95, 0x08, 0x81, 0x02, 0x95, 0x01, 0x75, 0x08, 0x81, 0x01, 0x95, 0x05, 0x75, 0x01,
    0x05, 0x08, 0x19, 0x01, 0x29, 0x05, 0x91, 0x02, 0x95, 0x01, 0x75, 0x03, 0x91, 0x01, 0x95, 0x06,
    0x75, 0x08, 0x15, 0x00, 0x25, 0x65, 0x05, 0x07, 0x19, 0x00, 0x29, 0x65, 0x81, 0x00, 0xc0,
];

const BOOT_MOUSE = [
    0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x09, 0x01, 0xa1, 0x00, 0x05, 0x09, 0x19, 0x01, 0x29, 0x03,
    0x15, 0x00, 0x25, 0x01, 0x95, 0x03, 0x75, 0x01, 0x81, 0x02, 0x95, 0x01, 0x75, 0x05, 0x81, 0x01,
    0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x02, 0x81, 0x06,
    0xc0, 0xc0,
];

const VENDOR_MIXED = [
    0x06, 0x00, 0xff, 0x09, 0x01, 0xa1, 0x01,
    0x85, 0x05,
    0x16, 0x00, 0x80, 0x26, 0xff, 0x7f,
    0x75, 0x10, 0x95, 0x01,
    0x0b, 0x34, 0x12, 0x0d, 0x00,
    0x55, 0x0e,
    0x66, 0x01, 0x10,
    0x81, 0x02,
    0xa4,
    0x15, 0x00, 0x25, 0xff, 0x75, 0x08, 0x95, 0x02,
    0x09, 0x02, 0xb1, 0x02,
    0xb4,
    0xfe, 0x02, 0x00, 0xaa, 0xbb,
    0x09, 0x03, 0x91, 0x02,
    0xc0,
    0x26, 0xff,
];

const SPLIT_REPORT = [
    0x05, 0x01, 0x09, 0x02, 0xa1, 0x01,
    0x85, 0x01,
    0x05, 0x09, 0x19, 0x01, 0x29, 0x08, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,
    0x05, 0x01, 0x09, 0x01, 0xa1, 0x00,
    0x09, 0x30, 0x09, 0x31, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x02, 0x81, 0x06,
    0xc0,
    0xc0,
];

describe("parseReportDescriptor", () => {
    it("parses the boot keyboard descriptor", () => {
        const collections = HID.parseReportDescriptor(BOOT_KEYBOARD);
        assert.strictEqual(collections.length, 1);

        const keyboard = collections[0];
        assert.strictEqual(keyboard.usagePage, 0x01);
        assert.strictEqual(keyboard.usage, 0x06);
        assert.strictEqual(keyboard.type, 0x01);
        assert.deepStrictEqual(keyboard.children, []);
        assert.deepStrictEqual(keyboard.featureReports, []);

        assert.strictEqual(keyboard.inputReports.length, 1);
        const input = keyboard.inputReports[0];
        assert.strictEqual(input.reportId, 0);
        assert.strictEqual(input.byteLength, 8);

        const [modifiers, reserved, keys] = input.items;
        assert.strictEqual(modifiers.isRange, true);
        assert.strictEqual(modifiers.isArray, false);
        assert.strictEqual(modifiers.isAbsolute, true);
        assert.strictEqual(modifiers.usageMinimum, 0x000700e0);
        assert.strictEqual(modifiers.usageMaximum, 0x000700e7);
        assert.deepStrictEqual(modifiers.usages, []);
        assert.strictEqual(modifiers.reportSize, 1);
        assert.strictEqual(modifiers.reportCount, 8);

        assert.strictEqual(reserved.isConstant, true);
        assert.strictEqual(reserved.isRange, false);
        assert.strictEqual(reserved.usageMinimum, 0);

        assert.strictEqual(keys.isArray, true);
        assert.strictEqual(keys.reportCount, 6);
        assert.strictEqual(keys.logicalMaximum, 0x65);
        assert.strictEqual(keys.usageMinimum, 0x00070000);
        assert.strictEqual(keys.usageMaximum, 0x00070065);

        assert.strictEqual(keyboard.outputReports.length, 1);
        const output = keyboard.outputReports[0];
        assert.strictEqual(output.byteLength, 1);
        assert.strictEqual(output.items[0].usageMinimum, 0x00080001);
        assert.strictEqual(output.items[0].usageMaximum, 0x00080005);
        assert.strictEqual(output.items[1].isConstant, true);
    });

    it("parses the boot mouse descriptor, with reports in the collection and its parent", () => {
        const [mouse] = HID.parseReportDescriptor(Buffer.from(BOOT_MOUSE));
        assert.strictEqual(mouse.usagePage, 0x01);
        assert.strictEqual(mouse.usage, 0x02);
        assert.deepStrictEqual(mouse.inputReports, mouse.children[0].inputReports);

        assert.strictEqual(mouse.children.length, 1);
        const pointer = mouse.children[0];
        assert.strictEqual(pointer.usage, 0x01);
        assert.strictEqual(pointer.type, 0x00);

        const input = pointer.inputReports[0];
        assert.strictEqual(input.byteLength, 3);
        const axes = input.items[2];
        assert.deepStrictEqual(axes.usages, [0x00010030, 0x00010031]);
        assert.strictEqual(axes.logicalMinimum, -127);
        assert.strictEqual(axes.logicalMaximum, 127);
        assert.strictEqual(axes.isAbsolute, false);
    });

    it("handles report ids, push/pop, extended usages, units, signed values and long items", () => {
        const [collection] = HID.parseReportDescriptor(new Uint8Array(VENDOR_MIXED));
        assert.strictEqual(collection.usagePage, 0xff00);

        const input = collection.inputReports[0];
        assert.strictEqual(input.reportId, 5);
        assert.strictEqual(input.byteLength, 2);
        const value = input.items[0];
        assert.deepStrictEqual(value.usages, [0x000d1234]);
        assert.strictEqual(value.logicalMinimum, -32768);
        assert.strictEqual(value.logicalMaximum, 32767);
        assert.strictEqual(value.unitExponent, -2);
        assert.strictEqual(value.unitSystem, "si-linear");
        assert.strictEqual(value.unitFactorTimeExponent, 1);
        assert.strictEqual(value.unitFactorLengthExponent, 0);

        const feature = collection.featureReports[0];
        assert.strictEqual(feature.reportId, 5);
        assert.strictEqual(feature.byteLength, 2);
        assert.strictEqual(feature.items[0].logicalMinimum, 0);
        assert.strictEqual(feature.items[0].logicalMaximum, 255);
        assert.strictEqual(feature.items[0].unitExponent, -2);
        assert.deepStrictEqual(feature.items[0].usages, [0xff000002]);

        const output = collection.outputReports[0];
        assert.strictEqual(output.reportId, 5);
        assert.strictEqual(output.byteLength, 2);
        assert.strictEqual(output.items[0].reportSize, 16);
        assert.strictEqual(output.items[0].logicalMinimum, -32768);
        assert.deepStrictEqual(output.items[0].usages, [0xff000003]);
    });

    it("gives the whole report length when a report spans collections", () => {
        const [app] = HID.parseReportDescriptor(SPLIT_REPORT);
        assert.strictEqual(app.inputReports[0].reportId, 1);
        assert.strictEqual(app.inputReports[0].byteLength, 3);
        assert.strictEqual(app.inputReports[0].items.length, 2);
        assert.strictEqual(app.children[0].inputReports[0].byteLength, 3);
        assert.strictEqual(app.children[0].inputReports[0].items.length, 1);
    });

    it("keeps the report id across push and pop, and ignores report id 0", () => {
        const [collection] = HID.parseReportDescriptor([
            0x06, 0x00, 0xff, 0x09, 0x01, 0xa1, 0x01, 0x75, 0x08, 0x95, 0x01,
            0xa4, 0x85, 0x03, 0xb4, 0x09, 0x01, 0x81, 0x02,
            0x85, 0x00, 0x09, 0x02, 0xb1, 0x02,
            0xc0,
        ]);
        assert.strictEqual(collection.inputReports[0].reportId, 3);
        assert.strictEqual(collection.featureReports[0].reportId, 3);
    });

    it("ignores collections nested more than 50 deep", () => {
        const bytes = [];
        for (let i = 0; i < 60; i++) bytes.push(0xa1, 0x02);
        bytes.push(0x75, 0x08, 0x95, 0x01, 0x81, 0x02);
        for (let i = 0; i < 60; i++) bytes.push(0xc0);
        let collection = HID.parseReportDescriptor(bytes)[0];
        let depth = 1;
        while (collection.children.length > 0) {
            collection = collection.children[0];
            depth++;
        }
        assert.strictEqual(depth, 50);
        assert.strictEqual(collection.inputReports[0].byteLength, 1);
    });

    it("parses the blink(1) descriptor", () => {
        const [collection] = HID.parseReportDescriptor(blink1.REPORT_DESCRIPTOR);
        assert.deepStrictEqual(
            collection.featureReports.map((r) => [r.reportId, r.byteLength]),
            [[blink1.REPORT_ID, blink1.REPORT_LENGTH], [blink1.REPORT2_ID, blink1.REPORT2_LENGTH]]
        );
    });

    it("keeps the usage page each usage was declared with", () => {
        const [collection] = HID.parseReportDescriptor([
            0x05, 0x01, 0x09, 0x02, 0xa1, 0x01,
            0x05, 0x01, 0x09, 0x30, 0x05, 0x09, 0x09, 0x01, 0x09, 0x02,
            0x15, 0x00, 0x25, 0x01, 0x75, 0x08, 0x95, 0x03, 0x81, 0x02,
            0x09, 0x38, 0x05, 0x0c, 0x75, 0x08, 0x95, 0x01, 0x81, 0x02,
            0xc0,
        ]);
        const [mixed, trailing] = collection.inputReports[0].items;
        assert.deepStrictEqual(mixed.usages, [0x00010030, 0x00090001, 0x00090002]);
        assert.deepStrictEqual(trailing.usages, [0x00090038]);
    });

    it("handles deeply nested collections without recursion", () => {
        const depth = 200000;
        const bytes = new Uint8Array(depth * 2 + 2);
        bytes.fill(0xa0, 0, depth);
        bytes.set([0x75, 0x08, 0x95, 0x01, 0x81, 0x02], depth);
        let collections;
        assert.doesNotThrow(() => {
            collections = HID.parseReportDescriptor(bytes);
        });
        assert.strictEqual(collections.length, 1);
    });

    it("does not throw on random input", () => {
        let seed = 1;
        const random = () => {
            seed = (seed * 1103515245 + 12345) % 0x80000000;
            return seed / 0x80000000;
        };
        for (let i = 0; i < 2000; i++) {
            const bytes = new Uint8Array(Math.floor(random() * 512));
            for (let j = 0; j < bytes.length; j++) bytes[j] = Math.floor(random() * 256);
            HID.parseReportDescriptor(bytes);
        }
    });

    it("returns nothing for an empty descriptor", () => {
        assert.deepStrictEqual(HID.parseReportDescriptor([]), []);
    });

    it("rejects input that is not bytes", () => {
        assert.throws(() => HID.parseReportDescriptor(), TypeError);
        assert.throws(() => HID.parseReportDescriptor(42), TypeError);
        assert.throws(() => HID.parseReportDescriptor("abc"), TypeError);
    });
});
