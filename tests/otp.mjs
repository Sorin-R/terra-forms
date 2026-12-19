import { createHmac } from "node:crypto";
export function totp(seed) {
  const bits = [...seed]
    .map((x) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(x)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const secret = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const h = createHmac("sha1", secret).update(b).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1000000).padStart(
    6,
    "0",
  );
}
