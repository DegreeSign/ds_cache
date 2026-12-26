declare const 
/** Configure write behavior */
cacheConfig: ({ writeAtomic: newWriteAtomic, }?: {
    writeAtomic?: boolean;
}) => boolean, 
/** Get write behavior */
getCacheConfig: () => boolean, 
/** Write file atomically */
wrtA: (fileName: string, inputData: string | Buffer) => boolean, 
/** Write to files */
wrt: (fileName: string, inputData: string) => boolean, 
/** Write JSON to files */
wrtJ: <T>(fileName: string, inputData: T) => boolean, 
/** Read files */
red: (fileName: string, disableLog?: boolean) => string | undefined, 
/** Read JSON files */
redJ: <T>(fileName: string, disableLog?: boolean) => T | undefined;
export { cacheConfig, getCacheConfig, wrtA, wrt, wrtJ, red, redJ, };
