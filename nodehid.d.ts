// Type definitions for node-hid 1.3
// Project: https://github.com/node-hid/node-hid#readme
// Definitions by: Mohamed Hegazy <https://github.com/mhegazy>
//                 Robert Kiss <https://github.com/ert78gb>
//                 Rob Moran <https://github.com/thegecko>
// Definitions: https://github.com/DefinitelyTyped/DefinitelyTyped

import { EventEmitter } from 'events'

export interface Device {
    vendorId: number
    productId: number
    path?: string | undefined
    serialNumber?: string | undefined
    manufacturer?: string | undefined
    product?: string | undefined
    release: number
    interface: number
    usagePage?: number | undefined
    usage?: number | undefined
}

export class HID extends EventEmitter {
    constructor(path: string, options?: { nonExclusive?: boolean })
    constructor(vid: number, pid: number, options?: { nonExclusive?: boolean })
    close(): void
    pause(): void
    read(callback: (err: any, data: number[]) => void): void
    readSync(): number[]
    readTimeout(time_out: number): number[]
    sendFeatureReport(data: number[] | Buffer): number
    getFeatureReport(report_id: number, report_length: number): number[]
    getInputReport(report_id: number, report_length: number): number[]
    resume(): void
    write(values: number[] | Buffer): number
    setNonBlocking(no_block: boolean | 0 | 1): void
    getDeviceInfo(): Device
    getReportDescriptor(): Buffer
    getCollections(): HIDCollectionInfo[]
}

export function devices(vid: number, pid: number): Device[]
export function devices(): Device[]

export function devicesAsync(vid: number, pid: number): Promise<Device[]>
export function devicesAsync(): Promise<Device[]>

export class HIDAsync extends EventEmitter {
    private constructor()

    static open(path: string, options?: { nonExclusive?: boolean }): Promise<HIDAsync>
    static open(vid: number, pid: number, options?: { nonExclusive?: boolean }): Promise<HIDAsync>

    close(): Promise<void>
    pause(): void
    read(time_out?: number | undefined): Promise<Buffer | undefined>
    sendFeatureReport(data: number[] | Buffer): Promise<number>
    getFeatureReport(report_id: number, report_length: number): Promise<Buffer>
    getInputReport(report_id: number, report_length: number): Promise<Buffer>
    resume(): void
    write(values: number[] | Buffer): Promise<number>
    setNonBlocking(no_block: boolean | 0 | 1): Promise<void>
    getDeviceInfo(): Promise<Device>
    getReportDescriptor(): Promise<Buffer>
    getCollections(): Promise<HIDCollectionInfo[]>
}

export type HIDUnitSystem =
    | 'none'
    | 'si-linear'
    | 'si-rotation'
    | 'english-linear'
    | 'english-rotation'
    | 'vendor-defined'
    | 'reserved'

export interface HIDReportItem {
    isAbsolute: boolean
    isArray: boolean
    isBufferedBytes: boolean
    isConstant: boolean
    isLinear: boolean
    isRange: boolean
    isVolatile: boolean
    hasNull: boolean
    hasPreferredState: boolean
    wrap: boolean
    usages: number[]
    usageMinimum: number
    usageMaximum: number
    reportSize: number
    reportCount: number
    unitExponent: number
    unitSystem: HIDUnitSystem
    unitFactorLengthExponent: number
    unitFactorMassExponent: number
    unitFactorTimeExponent: number
    unitFactorTemperatureExponent: number
    unitFactorCurrentExponent: number
    unitFactorLuminousIntensityExponent: number
    logicalMinimum: number
    logicalMaximum: number
    physicalMinimum: number
    physicalMaximum: number
}

export interface HIDReportInfo {
    reportId: number
    byteLength: number
    items: HIDReportItem[]
}

export interface HIDCollectionInfo {
    usagePage: number
    usage: number
    type: number
    children: HIDCollectionInfo[]
    inputReports: HIDReportInfo[]
    outputReports: HIDReportInfo[]
    featureReports: HIDReportInfo[]
}

export function parseReportDescriptor(descriptor: Buffer | Uint8Array | number[]): HIDCollectionInfo[]

export function setDriverType(type: 'hidraw' | 'libusb'): void

export function getHidapiVersion(): string
