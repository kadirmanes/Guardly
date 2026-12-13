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
 * Her eski belge yeni kimlikle kopyalanır (legacyId alanı eski kimliği tutar) ve
 * kopya yazıldıktan sonra eski belge silinir; böylece listelerde çift kayıt
 * görünmez. Aynı çift için birden fazla eski belge varsa fazlalar da silinir.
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
  let removed = 0;
  const writer = db.bulkWriter();
  const toDelete = [];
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
      // Bu çift için yeni kimlikli belge zaten var (veya bu çalıştırmada oluşturuluyor): eskiyi kaldır.
      console.log(`${apply ? 'Silinecek' : '[deneme] silinecek'} (çift kayıt) ${d.id}`);
      toDelete.push({ ref: d.ref, newId });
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
    toDelete.push({ ref: d.ref, newId });
    created++;
  }

  await writer.close();

  // 2. aşama: eski belgeyi yalnızca yeni kimlikli kopyası gerçekten varsa sil.
  if (apply) {
    for (const { ref, newId } of toDelete) {
      const copy = await db.collection('watchRelationships').doc(newId).get();
      if (copy.exists) {
        await ref.delete();
        removed++;
      } else {
        console.warn(`Silinmedi (kopya bulunamadı): ${ref.id}`);
      }
    }
  } else {
    removed = toDelete.length;
  }
  console.log(`\nToplam: ${snap.size} | yeni: ${created} | silinen eski: ${removed} | zaten uygun: ${alreadyOk} | atlanan: ${skipped}`);
  if (!apply) console.log('Deneme modu: hiçbir şey yazılmadı. Uygulamak için --apply ekleyin.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
