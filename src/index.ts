import { saveCache, readCache, getCacheDir, setCacheDir } from "./code/cache";
import { redJCompressed, wrtJCompressed } from "./code/compress";
import { safeFolder, delFolder, delFile, fileStats } from "./code/dir";
import { cacheConfig, getCacheConfig, wrtA, wrt, wrtJ, red, redJ } from "./code/disk";

export {
    cacheConfig,
    getCacheConfig,
    wrtA,
    wrt,
    wrtJ,
    wrtJCompressed,
    red,
    redJ,
    redJCompressed,
    safeFolder,
    delFolder,
    delFile,
    fileStats,
    saveCache,
    readCache,
    getCacheDir,
    setCacheDir,
}