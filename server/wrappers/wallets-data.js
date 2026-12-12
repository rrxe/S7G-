import {
  WalletContractV1R1, WalletContractV1R2, WalletContractV1R3,
  WalletContractV2R1, WalletContractV2R2, WalletContractV3R1, WalletContractV3R2,
  WalletContractV4 as WalletContractV4R2, WalletContractV5Beta, WalletContractV5R1
} from '@ton/ton';
import { WalletContractV4R1 } from './wallet-contract-v4-r1.js';

const loadV1 = slice => ({ publicKey: slice.loadBuffer(32) });
const loadV2 = slice => ({ publicKey: slice.loadBuffer(32) });
const loadV3 = slice => { slice.loadUint(32); slice.loadUint(32); return { publicKey: slice.loadBuffer(32) }; };
const loadV4 = slice => { slice.loadUint(32); slice.loadUint(32); const publicKey = slice.loadBuffer(32); slice.loadMaybeRef(); return { publicKey }; };
const loadV5Beta = slice => { slice.loadBoolean(); slice.loadUint(32); slice.loadUintBig(80); const publicKey = slice.loadBuffer(32); slice.loadMaybeRef(); return { publicKey }; };
const loadV5 = slice => { slice.loadBoolean(); slice.loadUint(32); slice.loadUint(32); const publicKey = slice.loadBuffer(32); slice.loadMaybeRef(); return { publicKey }; };

const supported = [
  [WalletContractV1R1, loadV1], [WalletContractV1R2, loadV1], [WalletContractV1R3, loadV1],
  [WalletContractV2R1, loadV2], [WalletContractV2R2, loadV2],
  [WalletContractV3R1, loadV3], [WalletContractV3R2, loadV3],
  [WalletContractV4R1, loadV4], [WalletContractV4R2, loadV4],
  [WalletContractV5Beta, loadV5Beta], [WalletContractV5R1, loadV5]
].map(([Contract, load]) => ({ wallet: Contract.create({ workchain: 0, publicKey: Buffer.alloc(32) }), load }));

export function tryParsePublicKey(stateInit) {
  if (!stateInit.code || !stateInit.data) return null;
  for (const item of supported) {
    try {
      if (item.wallet.init.code.equals(stateInit.code)) return item.load(stateInit.data.beginParse()).publicKey;
    } catch { /* Try the next known wallet layout. */ }
  }
  return null;
}
