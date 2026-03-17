const { generateKeyPairSync, randomBytes } = require('crypto');
const { Client } = require('pg');

const QP_NODE = 'https://qqp.io:8080';
const DISPLAY_NAME = 'AppReviewer';

async function main() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
    publicKeyEncoding: { type: 'spki', format: 'der' },
  });

  const pubRaw = publicKey.slice(-32);
  const pubHex = pubRaw.toString('hex');
  const pkcs8B64 = privateKey.toString('base64');
  const shardFull = randomBytes(32);
  const shardFullHex = shardFull.toString('hex');
  const shardPart = shardFullHex.slice(0, 32);

  console.log('QP address:', pubHex);

  const shardRes = await fetch(`${QP_NODE}/k2/setShard`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: pubHex.toLowerCase(), shard: shardPart }),
  });
  console.log('setShard:', shardRes.status, await shardRes.text());

  const hasRes = await fetch(`${QP_NODE}/k2/hasShard?address=${pubHex.toLowerCase()}`);
  console.log('hasShard:', await hasRes.text());

  const balRes = await fetch(`${QP_NODE}/balance/${pubHex.toLowerCase()}`);
  console.log('balance:', await balRes.text());

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  const result = await client.query(
    `UPDATE users SET qp_address = $1 WHERE "displayName" = $2 RETURNING id, "displayName", qp_address`,
    [pubHex.toLowerCase(), DISPLAY_NAME]
  );
  await client.end();

  if (result.rows.length === 0) {
    console.error('ERROR: User not found:', DISPLAY_NAME);
    return;
  }
  console.log('DB row:', JSON.stringify(result.rows[0]));

  const exportData = {
    type: 'QP_WALLET_EXPORT_V1',
    name: 'AppReviewer Wallet',
    pubHex,
    pkcs8_b64: pkcs8B64,
    shard_full_hex: shardFullHex,
    created_at_unix: Math.floor(Date.now() / 1000),
  };

  console.log('\n===WALLET EXPORT===');
  console.log('-----BEGIN QP WALLET EXPORT-----');
  console.log(JSON.stringify(exportData));
  console.log('-----END QP WALLET EXPORT-----');
  console.log('\n===SEND TO THIS ADDRESS===');
  console.log(pubHex);
}

main().catch(console.error);
