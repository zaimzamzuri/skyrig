/** Writes a made-up secret to the real key store of this computer, reads it back and removes it. */
import { OsVault, newRef, osEntries } from '@skyrig/credential-vault';
import { Redactor } from '@skyrig/logging';

const vault = new OsVault(await osEntries('Skyrig check'), new Redactor());
const ref = newRef('check');
const secret = 'z9'.repeat(2500);
try {
  await vault.put(ref, secret);
  if ((await vault.get(ref)) !== secret) throw new Error('The key store gave back something else.');
} finally {
  await vault.delete(ref);
}
const gone = await vault.get(ref).then(() => false, () => true);
console.log(gone ? 'The key store works, and nothing was left behind.' : 'The key store kept the entry.');
process.exitCode = gone ? 0 : 1;
