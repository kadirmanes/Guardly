/*
 * Eski watchRelationships belgelerini yeni deterministik kimliğe
 * ({protectedUserId}_{watcherUserId}) taşır. Yeni Firestore kuralları profil
 * okuma iznini bu kimliğe göre verdiği için, kurallar yayınlanmadan ÖNCE bir kez
 * çalıştırılmalıdır.
 *
 * Kullanım (functions klasöründe):
 *   npm install
 *   GOOGLE_APPLICATION_CREDENTIALS=/yol/service-account.json node scripts/migrate-watch-relationships.js          # deneme (yazmaz)
 *   GOOGLE_APPLICATION_CREDENTIALS=/yol/service-account.json node scripts/migrate-watch-relationships.js --apply  # uygular
 *
 * Eski belgeler silinmez; yalnızca yeni kimlikli kopyaları oluşturulur
 * (legacyId alanı eski belgeyi gösterir). Kontrol ettikten sonra eskileri
 * Firebase konsolundan silebilirsiniz.
 */
const admin = require('firebase-admin');

admin.initializeApp();
const db = admin.firestore();
const apply = process.argv.includes('--apply');

async function main() {
  const snap = await db.collection('watchRelationships').get();
  let created = 0;
  let alreadyOk = 0;
  let skipped = 0;
  const writer = db.bulkWriter();
  const seen = new Set(snap.docs.map((d) => d.id));

  for (const d of snap.docs) {
    const { protectedUserId, watcherUserId, createdAt } = d.data();
    if (typeof protectedUserId !== 'string' || typeof watcherUserId !== 'string') {
      console.warn(`Atlandı (eksik alan): ${d.id}`);
      skipped++;
      continue;
    }
    const newId = `${protectedUserId}_${watcherUserId}`;
    if (d.id === newId) {
      alreadyOk++;
      continue;
    }
    if (seen.has(newId)) {
      alreadyOk++;
      continue;
    }
    seen.add(newId);
    const target = db.collection('watchRelationships').doc(newId);
    console.log(`${apply ? 'Oluşturuluyor' : '[deneme]'} ${d.id} -> ${newId}`);
    if (apply) {
      writer.create(target, {
        protectedUserId,
        watcherUserId,
        requestId: 'legacy-migration',
        createdAt: createdAt ?? admin.firestore.FieldValue.serverTimestamp(),
        legacyId: d.id,
      });
    }
    created++;
  }

  await writer.close();
  console.log(`\nToplam: ${snap.size} | yeni: ${created} | zaten uygun: ${alreadyOk} | atlanan: ${skipped}`);
  if (!apply) console.log('Deneme modu: hiçbir şey yazılmadı. Uygulamak için --apply ekleyin.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
