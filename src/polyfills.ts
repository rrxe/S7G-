// Must be the FIRST import in main.tsx: @ton/core and @tonconnect/* expect a global Buffer in the browser.
import { Buffer } from 'buffer';

const g = globalThis as any;
if (!g.Buffer) g.Buffer = Buffer;
if (!g.global) g.global = g;
if (!g.process) g.process = { env: {} };
