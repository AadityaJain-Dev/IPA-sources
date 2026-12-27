import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMachO } from '../src/macho.js';
import {
  CPU, LC, buildFat, buildMachO, buildVersion, command, dylib, encryption, versionMin,
} from './helpers/macho-builder.js';

const program = buildMachO([
  command(LC.segment64, Buffer.alloc(64)),
  dylib('@executable_path/Frameworks/YTLite.dylib'),
  dylib('@rpath/CydiaSubstrate.framework/CydiaSubstrate', LC.loadWeakDylib),
  dylib('@rpath/Reexported.dylib', LC.reexportDylib),
  dylib('@loader_path/Lazy.dylib', LC.lazyLoadDylib),
  dylib('/System/Library/Frameworks/UIKit.framework/UIKit'),
  dylib('/usr/lib/libobjc.A.dylib'),
  dylib('@rpath/libswiftCore.dylib', LC.loadWeakDylib),
  dylib('@executable_path/Frameworks/YTLite.dylib'),
  encryption(0),
  buildVersion('15.0'),
]);

const loads = [
  '@executable_path/Frameworks/YTLite.dylib',
  '@rpath/CydiaSubstrate.framework/CydiaSubstrate',
  '@rpath/Reexported.dylib',
  '@loader_path/Lazy.dylib',
];

const facts = { loads, installName: null, encrypted: false, minOS: '15.0' };

/** A result that says why nothing was read, and nothing else. */
function assertUnread(result, pattern) {
  assert.match(result.unread, pattern);
  assert.equal(result.loads, undefined);
}

test('reads a 64-bit program: what it loads, without system and Swift libraries', () => {
  assert.deepEqual(parseMachO(program), facts);
});

test('reads a 32-bit dylib and its install name', () => {
  const data = buildMachO([
    dylib('/Library/MobileSubstrate/DynamicLibraries/YouPiP.dylib', LC.idDylib),
    dylib('/usr/lib/libSystem.B.dylib'),
    dylib('@rpath/CydiaSubstrate.framework/CydiaSubstrate'),
  ], { bits: 32 });
  assert.deepEqual(parseMachO(data), {
    loads: ['@rpath/CydiaSubstrate.framework/CydiaSubstrate'],
    installName: '/Library/MobileSubstrate/DynamicLibraries/YouPiP.dylib',
    encrypted: false,
    minOS: null,
  });
});

test('tells an encrypted program from an unencrypted one', () => {
  for (const cmd of [LC.encryptionInfo, LC.encryptionInfo64]) {
    assert.equal(parseMachO(buildMachO([encryption(1, cmd)])).encrypted, true);
    assert.equal(parseMachO(buildMachO([encryption(0, cmd)])).encrypted, false);
  }
});

test('reads the minimum iOS from either version command', () => {
  assert.equal(parseMachO(buildMachO([buildVersion('14.5')])).minOS, '14.5');
  assert.equal(parseMachO(buildMachO([buildVersion('17.0.1')])).minOS, '17.0.1');
  assert.equal(parseMachO(buildMachO([versionMin('12.1.4')], { bits: 32 })).minOS, '12.1.4');
  assert.equal(parseMachO(buildMachO([versionMin('0.0')])).minOS, null);
});

test('reads a buffer cut short after the load commands', () => {
  const whole = buildMachO([dylib('@rpath/A.dylib')], { trailing: 4096 });
  assert.deepEqual(parseMachO(whole.subarray(0, whole.length - 4096)).loads, ['@rpath/A.dylib']);
});

test('reports a buffer cut inside the header or the load commands as unread', () => {
  const needed = program.length - 64;
  for (let length = 0; length < needed; length += 1) {
    assertUnread(parseMachO(program.subarray(0, length)), /cut short|not a Mach-O/);
  }
  assert.deepEqual(parseMachO(program.subarray(0, needed)), facts);
});

test('reports a file that is not a Mach-O file as unread', () => {
  assertUnread(parseMachO(Buffer.alloc(0)), /cut short/);
  assertUnread(parseMachO(Buffer.from('<?xml version="1.0"?>')), /not a Mach-O/);
  // A Java class file starts like a fat file; its version number is read as an impossible slice count.
  assertUnread(parseMachO(Buffer.from('cafebabe00000037', 'hex')), /fat header/);
});

test('refuses absurd counts and sizes in the header', () => {
  const one = [dylib('@rpath/A.dylib')];
  assertUnread(parseMachO(buildMachO(one, { ncmds: 0xffffffff })), /count/);
  assertUnread(parseMachO(buildMachO(one, { ncmds: 2 })), /bad load command/);
  assertUnread(parseMachO(buildMachO(one, { sizeofcmds: 0xffffffff })), /cut short/);
  assertUnread(parseMachO(buildMachO([], { ncmds: 100000, sizeofcmds: 800000, trailing: 800000 })), /count/);
});

test('refuses a load command with a wrong size', () => {
  for (const size of [0, 4, 4096, 0xffffffff]) {
    const bad = dylib('@rpath/A.dylib');
    bad.writeUInt32LE(size, 4);
    assertUnread(parseMachO(buildMachO([bad])), /bad load command/);
  }
  for (const cmd of [LC.loadDylib, LC.idDylib, LC.encryptionInfo, LC.buildVersion, LC.versionMinIphoneos]) {
    assertUnread(parseMachO(buildMachO([command(cmd)])), /bad load command/);
  }
});

test('refuses a library name outside its command, or too long', () => {
  for (const offset of [0, 8, 4096, 0xffffffff]) {
    const bad = dylib('@rpath/A.dylib');
    bad.writeUInt32LE(offset, 8);
    assertUnread(parseMachO(buildMachO([bad])), /bad load command/);
  }
  assertUnread(parseMachO(buildMachO([dylib(`@rpath/${'a'.repeat(5000)}`)])), /bad load command/);
});

test('refuses more libraries than any app loads', () => {
  const many = Array.from({ length: 2000 }, (_, i) => dylib(`@rpath/${i}.dylib`));
  assertUnread(parseMachO(buildMachO(many)), /too many libraries/);
});

const other = buildMachO([dylib('@rpath/Other.dylib')]);

test('picks the arm64 slice of a fat file and says where it starts', () => {
  for (const wide of [false, true]) {
    const fat = buildFat([{ cpu: CPU.arm, data: other }, { cpu: CPU.arm64, data: program }], { wide });
    assert.deepEqual(parseMachO(fat), { ...facts, sliceOffset: 8192 });
  }
});

test('takes the first slice of a fat file without arm64', () => {
  const fat = buildFat([{ cpu: CPU.x86_64, data: other }, { cpu: CPU.arm, data: program }]);
  assert.deepEqual(parseMachO(fat).loads, ['@rpath/Other.dylib']);
});

test('reports a slice beyond the bytes read as unread, and says where it starts', () => {
  const fat = buildFat([{ cpu: CPU.arm64, data: program }], { align: 64 * 1024 });
  const expected = { unread: 'the slice starts beyond the bytes read', sliceOffset: 65536 };
  assert.deepEqual(parseMachO(fat.subarray(0, 32 * 1024)), expected);
  assert.deepEqual(parseMachO(fat, { maxBytes: 32 * 1024 }), expected);
  assert.deepEqual(parseMachO(fat), { ...facts, sliceOffset: 65536 });
});

test('looks no further than maxBytes into a thin file', () => {
  assertUnread(parseMachO(program, { maxBytes: 100 }), /cut short/);
});

test('refuses a fat header with absurd counts or offsets', () => {
  const fat = () => buildFat([{ cpu: CPU.arm64, data: program }]);
  for (const count of [0, 1000, 0xffffffff]) {
    const bad = fat();
    bad.writeUInt32BE(count, 4);
    assertUnread(parseMachO(bad), /bad fat header/);
  }
  const inside = fat();
  inside.writeUInt32BE(4, 16);
  assertUnread(parseMachO(inside), /bad fat header/);
  const huge = buildFat([{ cpu: CPU.arm64, data: program }], { wide: true });
  huge.writeBigUInt64BE(0xffffffffffffffffn, 16);
  assertUnread(parseMachO(huge), /bad fat header/);
  assertUnread(parseMachO(fat().subarray(0, 12)), /cut short/);
});

test('does not read past the size of a fat slice', () => {
  const fat = buildFat([{ cpu: CPU.arm64, data: program }]);
  fat.writeUInt32BE(40, 20);
  assertUnread(parseMachO(fat), /cut short/);
});

test('never throws, whatever the bytes are', () => {
  let seed = 1;
  const random = (limit) => {
    seed = (seed * 48271) % 2147483647;
    return seed % limit;
  };
  const samples = [program, buildFat([{ cpu: CPU.arm64, data: program }], { align: 64 })];
  for (let round = 0; round < 5000; round += 1) {
    const data = Buffer.from(samples[round % samples.length]);
    for (let change = 0; change <= random(8); change += 1) {
      const at = random(data.length - 4);
      data.writeUInt32LE(random(2) ? random(0x10000) : 0xffffffff - random(16), at);
    }
    const result = parseMachO(data.subarray(0, random(data.length) + 1));
    assert.ok(typeof result.unread === 'string' || Array.isArray(result.loads));
  }
});
