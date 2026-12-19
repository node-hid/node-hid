"use strict";

const UNIT_SYSTEMS = {
    0x0: "none",
    0x1: "si-linear",
    0x2: "si-rotation",
    0x3: "english-linear",
    0x4: "english-rotation",
    0xf: "vendor-defined",
};

function signedNibble(value) {
    value &= 0xf;
    return value & 0x8 ? value - 0x10 : value;
}

function readUnsigned(bytes, offset, size) {
    let value = 0;
    for (let i = size - 1; i >= 0; i--) {
        value = value * 256 + bytes[offset + i];
    }
    return value;
}

function toSigned(value, size) {
    if (size === 0) return 0;
    const bits = size * 8;
    const limit = Math.pow(2, bits - 1);
    return value >= limit ? value - Math.pow(2, bits) : value;
}

function initialGlobals() {
    return {
        usagePage: 0,
        logicalMinimum: 0,
        logicalMaximum: 0,
        logicalMaximumUnsigned: 0,
        physicalMinimum: 0,
        physicalMaximum: 0,
        physicalMaximumUnsigned: 0,
        unitExponent: 0,
        unit: 0,
        reportSize: 0,
        reportCount: 0,
    };
}

function initialLocals() {
    return {
        usages: [],
        usageMinimum: null,
        usageMaximum: null,
    };
}

function makeUsage(value, usagePage) {
    if (value > 0xffff) return value;
    return withPage(value, usagePage);
}

function withPage(value, usagePage) {
    return (usagePage & 0xffff) * 0x10000 + (value & 0xffff);
}

function pageOf(value) {
    return Math.floor(value / 0x10000);
}

function signedMaximum(minimum, maximumSigned, maximumUnsigned) {
    return minimum < 0 ? maximumSigned : maximumUnsigned;
}

function createCollection(globals, locals, type) {
    const usage = locals.usages.length > 0 ? locals.usages[0] : withPage(0, globals.usagePage);
    return {
        usagePage: pageOf(usage),
        usage: usage & 0xffff,
        type: type,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: [],
    };
}

function createItem(globals, locals, flags) {
    const isRange = locals.usageMinimum !== null && locals.usageMaximum !== null;
    const unit = globals.unit;
    const system = unit & 0xf;
    const physicalMinimum = globals.physicalMinimum;
    const physicalMaximum = signedMaximum(physicalMinimum, globals.physicalMaximum, globals.physicalMaximumUnsigned);
    const logicalMinimum = globals.logicalMinimum;
    const logicalMaximum = signedMaximum(logicalMinimum, globals.logicalMaximum, globals.logicalMaximumUnsigned);

    return {
        isAbsolute: !(flags & 0x004),
        isArray: !(flags & 0x002),
        isBufferedBytes: !!(flags & 0x100),
        isConstant: !!(flags & 0x001),
        isLinear: !(flags & 0x010),
        isRange: isRange,
        isVolatile: !!(flags & 0x080),
        hasNull: !!(flags & 0x040),
        hasPreferredState: !(flags & 0x020),
        wrap: !!(flags & 0x008),
        usages: locals.usages.slice(),
        usageMinimum: isRange ? locals.usageMinimum : 0,
        usageMaximum: isRange ? locals.usageMaximum : 0,
        reportSize: globals.reportSize,
        reportCount: globals.reportCount,
        unitExponent: globals.unitExponent,
        unitSystem: UNIT_SYSTEMS[system] || "reserved",
        unitFactorLengthExponent: signedNibble(unit / 0x10),
        unitFactorMassExponent: signedNibble(unit / 0x100),
        unitFactorTimeExponent: signedNibble(unit / 0x1000),
        unitFactorTemperatureExponent: signedNibble(unit / 0x10000),
        unitFactorCurrentExponent: signedNibble(unit / 0x100000),
        unitFactorLuminousIntensityExponent: signedNibble(unit / 0x1000000),
        logicalMinimum: logicalMinimum,
        logicalMaximum: logicalMaximum,
        physicalMinimum: physicalMinimum,
        physicalMaximum: physicalMaximum,
    };
}

const MAX_COLLECTION_DEPTH = 50;

const REPORT_LISTS = {
    0x8: "inputReports",
    0x9: "outputReports",
    0xb: "featureReports",
};

function parseReportDescriptor(descriptor) {
    if (!ArrayBuffer.isView(descriptor) && !Array.isArray(descriptor)) {
        throw new TypeError("descriptor must be a Buffer, Uint8Array or array of numbers");
    }
    const bytes = Uint8Array.from(descriptor);

    const collections = [];
    const reportBits = { inputReports: new Map(), outputReports: new Map(), featureReports: new Map() };
    const reportInfos = [];
    const globalStack = [];
    let globals = initialGlobals();
    let locals = initialLocals();
    const open = [];
    let depth = 0;
    let reportId = 0;

    let offset = 0;
    while (offset < bytes.length) {
        const prefix = bytes[offset];

        if (prefix === 0xfe) {
            if (offset + 1 >= bytes.length) break;
            offset += 3 + bytes[offset + 1];
            continue;
        }

        const size = [0, 1, 2, 4][prefix & 0x3];
        const type = (prefix >> 2) & 0x3;
        const tag = prefix >> 4;
        if (offset + 1 + size > bytes.length) break;

        const unsigned = readUnsigned(bytes, offset + 1, size);
        const signed = toSigned(unsigned, size);
        offset += 1 + size;

        if (type === 0) {
            const current = open.length > 0 ? open[open.length - 1] : null;
            if (tag === 0xa) {
                depth++;
                if (depth <= MAX_COLLECTION_DEPTH) {
                    const collection = createCollection(globals, locals, unsigned);
                    if (current) current.children.push(collection);
                    else collections.push(collection);
                    open.push(collection);
                }
            } else if (tag === 0xc) {
                if (depth <= MAX_COLLECTION_DEPTH) open.pop();
                if (depth > 0) depth--;
            } else if (REPORT_LISTS[tag]) {
                const listName = REPORT_LISTS[tag];
                const bits = reportBits[listName];
                bits.set(reportId, (bits.get(reportId) || 0) + globals.reportSize * globals.reportCount);

                const item = createItem(globals, locals, unsigned);
                for (const collection of open) {
                    const list = collection[listName];
                    let report = list.find((r) => r.reportId === reportId);
                    if (!report) {
                        report = { reportId: reportId, byteLength: 0, items: [] };
                        list.push(report);
                        reportInfos.push({ listName: listName, report: report });
                    }
                    report.items.push(item);
                }
            }
            locals = initialLocals();
        } else if (type === 1) {
            switch (tag) {
                case 0x0: globals.usagePage = unsigned; break;
                case 0x1: globals.logicalMinimum = signed; break;
                case 0x2:
                    globals.logicalMaximum = signed;
                    globals.logicalMaximumUnsigned = unsigned;
                    break;
                case 0x3: globals.physicalMinimum = signed; break;
                case 0x4:
                    globals.physicalMaximum = signed;
                    globals.physicalMaximumUnsigned = unsigned;
                    break;
                case 0x5: globals.unitExponent = unsigned < 0x10 ? signedNibble(unsigned) : signed; break;
                case 0x6: globals.unit = unsigned; break;
                case 0x7: globals.reportSize = unsigned; break;
                case 0x8: if (unsigned >= 1 && unsigned <= 0xff) reportId = unsigned; break;
                case 0x9: globals.reportCount = unsigned; break;
                case 0xa: globalStack.push(Object.assign({}, globals)); break;
                case 0xb: if (globalStack.length > 0) globals = globalStack.pop(); break;
            }
        } else if (type === 2) {
            const usage = makeUsage(unsigned, globals.usagePage);
            switch (tag) {
                case 0x0: locals.usages.push(usage); break;
                case 0x1: locals.usageMinimum = usage; break;
                case 0x2: locals.usageMaximum = usage; break;
            }
        }
    }

    for (const info of reportInfos) {
        info.report.byteLength = Math.ceil((reportBits[info.listName].get(info.report.reportId) || 0) / 8);
    }

    return collections;
}

module.exports = { parseReportDescriptor };
