import {
    chmodSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import {
    getStrJSON,
    logErr,
    utf8
} from './utils';

let writeAtomic = true;
let writeCounter = 0;

const
    /** Configure write behavior */
    cacheConfig = ({
        writeAtomic: newWriteAtomic,
    }: {
        writeAtomic?: boolean;
    } = {}): boolean => {
        if (typeof newWriteAtomic == `boolean`) writeAtomic = newWriteAtomic;
        return writeAtomic;
    },
    /** Get write behavior */
    getCacheConfig = (): boolean => writeAtomic,
    /** Temporary file extension */
    temporaryFileExtension = `tmp`,
    /** Write file atomically */
    wrtA = (fileName: string, inputData: string | Buffer): boolean => {
        const temporaryFile = `${fileName}.${process.pid}.${++writeCounter}.${Math.random().toString(36).slice(2, 10)}.${temporaryFileExtension}`;
        try {
            const mode = statSync(fileName, { throwIfNoEntry: false })?.mode; // capture existing mode
            writeFileSync(temporaryFile, inputData, utf8);
            if (mode) chmodSync(temporaryFile, mode); // preserve existing mode
            renameSync(temporaryFile, fileName); // atomic file replacement
            return true
        } catch (e) {
            try {
                rmSync(temporaryFile, { force: true });
            } catch (e) { };
            logErr({
                fileName,
                error: true,
            });
            return false;
        };
    },
    /** Write to files */
    wrt = (fileName: string, inputData: string): boolean => {
        try {
            if (inputData != undefined) {
                writeFileSync(fileName, inputData, utf8);
                return true
            } else logErr({ fileName });
        } catch (e) {
            logErr({
                fileName,
                error: true,
            });
        };
        return false
    },
    /** Write JSON to files */
    wrtJ = <T>(fileName: string, inputData: T): boolean => {
        try {
            const data = getStrJSON(inputData);
            if (data) {
                if (!writeAtomic) return wrt(fileName, data);
                if (wrtA(fileName, data)) return true;
                logErr({
                    fileName,
                    error: true,
                    json: true,
                });
            } else logErr({
                fileName,
                json: true,
            });
        } catch (e) {
            logErr({
                fileName,
                error: true,
                json: true,
            });
        };
        return false
    },
    /** Read files */
    red = (fileName: string, disableLog?: boolean): string | undefined => {
        try {
            return readFileSync(fileName, utf8);
        } catch (e) {
            logErr({
                fileName,
                disableLog,
                error: true,
                read: true,
            });
        };
    },
    /** Read JSON files */
    redJ = <T>(fileName: string, disableLog?: boolean): T | undefined => {
        try {
            const data = red(fileName, disableLog)
            return data ? JSON.parse(data) : undefined;
        } catch (e) {
            logErr({
                fileName,
                disableLog,
                error: true,
                read: true,
                json: true,
            });
        };
    };

export {
    cacheConfig,
    getCacheConfig,
    wrtA,
    wrt,
    wrtJ,
    red,
    redJ,
}