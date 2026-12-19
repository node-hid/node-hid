#!/usr/bin/env node

var HID = require('../');

// Linux: choose driverType
// default is 'hidraw', can also be 'libusb'
if( process.argv[2] ) {
    var type = process.argv[2];
    console.log("driverType:",type);
    HID.setDriverType( type );
}

function hex(value, digits) {
    return '0x' + value.toString(16).padStart(digits, '0');
}

var devices = HID.devices().map(function (d) {
    return Object.assign({}, d, {
        vendorId: hex(d.vendorId, 4),
        productId: hex(d.productId, 4),
        release: hex(d.release, 4),
        usagePage: hex(d.usagePage, 4),
        usage: hex(d.usage, 4),
    });
});

console.log('devices:', devices);
