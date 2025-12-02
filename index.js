// FILE: index.js — VIOLET CALLBACK (MEDIUM SECURITY MODE)

const express = require("express");
const crypto = require("crypto");
const mongoose = require("mongoose");
const bodyParser = require("body-parser");
const fetch = require("node-fetch");
const { URLSearchParams } = require("url");
const cookieParser = require('cookie-parser');
const path = require('path');

require("dotenv").config();

// ========== ENV ==========
const BOT_TOKEN_NEW = process.env.BOT_TOKEN;
const BOT_TOKEN_OLD = process.env.OLD_BOT_TOKEN;
const VIOLET_API_KEY = process.env.VIOLET_API_KEY;
const VIOLET_SECRET_KEY = process.env.VIOLET_SECRET_KEY;
const MONGO_URI = process.env.MONGO_URI;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD; // <-- Ambil password
const PORT = process.env.PORT || 37761;
const serverLogs = [];

// ========== CONNECT MONGODB ==========
mongoose.connect(MONGO_URI)
    .then(() => console.log("✅ Callback Server Connected"))
    .catch(err => console.error("❌ Mongo Error:", err));

// ========== EXPRESS APP SETUP ==========
    function addSystemLog(message, type = 'INFO') {
    const time = new Date().toLocaleTimeString('id-ID', { hour12: false });
    // Simpan ke array (maksimal 50 log)
    serverLogs.push({ time, message, type });
    if (serverLogs.length > 50) serverLogs.shift(); 
    // Tetap tampilkan di console server
    console.log(`[${type}] ${message}`);
}

const app = express();

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(cookieParser()); // <-- Tambahkan cookie parser
app.use(express.static(path.join(__dirname, 'public'))); // <-- Sajikan file dari folder 'public'
// --- AKHIR MIDDLEWARE BARU ---

// ========== MODELS ==========
const User = require('./models/User');
const Product = require('./models/Product');
const Transaction = require('./models/Transaction');

// ✓ WHITELIST IP VIOLET MEDIAPAY
const VMP_ALLOWED_IP = new Set([
    "202.155.132.37",        // IPv4 resmi
    "2001:df7:5300:9::122"   // IPv6 resmi
]);

function getClientIp(req) {
    return (
        req.headers["x-forwarded-for"]?.split(",")[0] ||
        req.connection.remoteAddress ||
        req.socket.remoteAddress ||
        "UNKNOWN"
    );
}

// ========== SEND TELEGRAM ==========
async function sendTelegramMessage(token, userId, msg) {
    if (!token) return;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: "POST",
        body: new URLSearchParams({
            chat_id: userId,
            text: msg,
            parse_mode: "Markdown"
        })
    }).catch(e => console.log("TG SEND ERROR:", e.message));
}

// ========== DELIVER PRODUCT ==========
async function deliverProduct(userId, productId) {
    try {
        const product = await Product.findById(productId);

        if (!product || product.kontenProduk.length === 0) {
            return sendTelegramMessage(
                BOT_TOKEN_NEW,
                userId,
                "⚠️ Produk sedang kosong, hubungi Admin!"
            );
        }

        const key = product.kontenProduk.shift();

        await Product.updateOne(
            { _id: productId },
            {
                $set: { kontenProduk: product.kontenProduk },
                $inc: { stok: -1, totalTerjual: 1 }
            }
        );

        sendTelegramMessage(
            BOT_TOKEN_NEW,
            userId,
            `🎉 *Produk Berhasil Dikirim!*\n\n*Produk:* ${product.namaProduk}\n*Konten:* \`${key}\``
        );
    } catch (err) {
        console.log("Deliver error:", err);
        sendTelegramMessage(
            BOT_TOKEN_NEW,
            userId,
            "❌ Terjadi kesalahan pengiriman produk."
        );
    }
}

// ====================================================================
// ======================= MEDIUM SECURITY CALLBACK ===================
// ====================================================================

// Sajikan halaman login
app.get('/login', (req, res) => {
    if (req.cookies.admin_token) {
        // Jika sudah login, redirect ke panel
        return res.redirect('/admin');
    }
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

// Proses login
app.post('/api/login', (req, res) => {
    const { password } = req.body;
    if (password === ADMIN_PASSWORD) {
        // Buat token sederhana
        const authToken = crypto.randomBytes(20).toString('hex');
        res.cookie('admin_token', authToken, { httpOnly: true, maxAge: 3600000 }); // 1 jam
        res.json({ success: true, message: 'Login berhasil!' });
    } else {
        res.status(401).json({ success: false, message: 'Password salah!' });
    }
});

// Proses logout
app.get('/api/logout', (req, res) => {
    res.clearCookie('admin_token');
    res.redirect('/login');
});


// --- 2. Middleware Keamanan untuk API & Panel ---
const webAdminGuard = (req, res, next) => {
    const token = req.cookies.admin_token;
    if (token) {
        next(); // Lanjutkan
    } else {
        // Jika API call, kirim 401
        if (req.path.startsWith('/api/')) {
            return res.status(401).json({ success: false, message: 'Akses ditolak' });
        }
        // Jika halaman, redirect ke login
        return res.redirect('/login');
    }
};


// --- 3. Halaman Panel Admin Utama ---
// Lindungi panel admin dengan guard
// Menggunakan '/admin' seperti permintaan Anda
app.get('/admin', webAdminGuard, (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});


// --- 4. API Endpoints untuk Fitur Admin ---
// API untuk mendapatkan Statistik (Dashboard)
app.get('/api/stats', webAdminGuard, async (req, res) => {
    try {
        const totalUsers = await User.countDocuments();
        const totalProducts = await Product.countDocuments();
        const totalTransactions = await Transaction.countDocuments({ status: 'SUCCESS' });
        const revenueResult = await Transaction.aggregate([
            { $match: { status: 'SUCCESS' } },
            { $group: { _id: null, totalRevenue: { $sum: "$totalBayar" } } }
        ]);
        const totalRevenue = revenueResult[0]?.totalRevenue || 0;
        const pendingTransactions = await Transaction.countDocuments({ status: 'PENDING' });
        const failedTransactions = await Transaction.countDocuments({ status: { $in: ['FAILED', 'EXPIRED'] } }); // Tambahan untuk card FAILED

        res.json({
            success: true,
            stats: {
                totalUsers,
                totalProducts,
                totalTransactions,
                totalRevenue: totalRevenue.toLocaleString('id-ID'),
                pendingTransactions,
                failedTransactions,
                uptime: process.uptime() // <--- TAMBAHAN: Detik server berjalan
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// API untuk mengambil Log Server
app.get('/api/logs', webAdminGuard, (req, res) => {
    res.json({ success: true, logs: serverLogs });
});

// GET: Mendapatkan semua produk
app.get('/api/products', webAdminGuard, async (req, res) => {
    try {
        const products = await Product.find({}).sort({ kategori: 1, namaProduk: 1 });
        res.json({ success: true, products });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST: Membuat produk baru
app.post('/api/products', webAdminGuard, async (req, res) => {
    try {
        const { kategori, namaProduk, harga, deskripsi, stok } = req.body;
        
        // Asumsi stok adalah array dari string, dipisah newline.
        // Jika Anda mengirim 'kontenProduk' sebagai string, kita proses
        let kontenProduk = [];
        if (stok && typeof stok === 'string') {
            kontenProduk = stok.split('\n').map(line => line.trim()).filter(line => line.length > 0);
        }

        const newProduct = new Product({
            kategori: kategori.toUpperCase(),
            namaProduk,
            harga: parseInt(harga),
            deskripsi,
            kontenProduk: kontenProduk,
            stok: kontenProduk.length // Stok dihitung dari jumlah item
        });
        
        await newProduct.save();
        res.json({ success: true, message: 'Produk berhasil dibuat!', product: newProduct });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// PUT: Mengupdate produk
app.put('/api/products/:id', webAdminGuard, async (req, res) => {
    try {
        const { id } = req.params;
        const { kategori, namaProduk, harga, deskripsi } = req.body;
        
        const updatedProduct = await Product.findByIdAndUpdate(id, {
            kategori: kategori.toUpperCase(),
            namaProduk,
            harga: parseInt(harga),
            deskripsi
        }, { new: true }); // 'new: true' agar mengembalikan dokumen yang sudah diupdate

        if (!updatedProduct) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
        }
        res.json({ success: true, message: 'Produk berhasil diupdate!', product: updatedProduct });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// DELETE: Menghapus produk
app.delete('/api/products/:id', webAdminGuard, async (req, res) => {
    try {
        const { id } = req.params;
        const deletedProduct = await Product.findByIdAndDelete(id);

        if (!deletedProduct) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
        }
        res.json({ success: true, message: 'Produk berhasil dihapus!' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST: Menambah stok ke produk
app.post('/api/products/:id/stock', webAdminGuard, async (req, res) => {
    try {
        const { id } = req.params;
        const { stockContent } = req.body; // Ini adalah string dari textarea

        if (!stockContent) {
            return res.status(400).json({ success: false, message: 'Konten stok tidak boleh kosong' });
        }

        const kontenArray = stockContent.split('\n').map(line => line.trim()).filter(line => line.length > 0);
        
        const updatedProduct = await Product.findByIdAndUpdate(id, {
            $push: { kontenProduk: { $each: kontenArray } },
            $inc: { stok: kontenArray.length }
        }, { new: true });

        if (!updatedProduct) {
            return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
        }
        res.json({ success: true, message: `Berhasil menambah ${kontenArray.length} stok!`, product: updatedProduct });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post("/violet-callback", async (req, res) => {
    const data = req.body;

    const refid = data.ref || data.ref_id || data.ref_kode;
    const status = (data.status || "").toLowerCase();

    // Ambil Signature dari header atau body
    const incomingSignature =
        data.signature ||
        data.sign ||
        data.sig ||
        req.headers["x-callback-signature"] ||
        req.headers["x-signature"] ||
        req.headers["signature"] ||
        req.headers["x-hmac-sha256"] ||
        null;

    const clientIp = getClientIp(req);

    // [NEXUS LOG] Log awal koneksi masuk
    addSystemLog(`Callback Masuk | IP: ${clientIp} | Ref: ${refid} | Status: ${status}`, "INCOMING");

    if (!refid) return res.status(200).send({ status: true });

    try {
        // --- LOGIKA BOT BARU (PROD/TOPUP) ---
        if (refid.startsWith("PROD-") || refid.startsWith("TOPUP-")) {

            const trx = await Transaction.findOne({ refId: refid });

            if (!trx) {
                addSystemLog(`Transaksi tidak ditemukan: ${refid}`, "WARN");
                return res.status(200).send({ status: true });
            }

            if (trx.status === "SUCCESS") {
                addSystemLog(`Transaksi ${refid} sudah sukses sebelumnya. Skip update.`, "INFO");
                return res.status(200).send({ status: true });
            }

            // ========== HITUNG SIGNATURE (KEAMANAN) ==========
            const expectedSignature = crypto
                .createHmac("sha256", VIOLET_API_KEY)
                .update(refid)
                .digest("hex");

            // Validasi Signature
            if (incomingSignature) {
                if (incomingSignature !== expectedSignature) {
                    addSystemLog(`Signature Invalid! Ref: ${refid}. Request ditolak.`, "ERROR");
                    return res.status(200).send({ status: true });
                }
            } else {
                // Fallback cek IP jika tidak ada signature
                if (!VMP_ALLOWED_IP.has(clientIp)) {
                    addSystemLog(`IP Tidak Dikenal (${clientIp}) & Signature Kosong. Ref: ${refid}`, "ERROR");
                    return res.status(200).send({ status: true });
                }
                addSystemLog(`Signature kosong tapi IP Valid (${clientIp}). Lanjut proses.`, "WARN");
            }

            // ===================================================================
            //                             STATUS SUCCESS
            // ===================================================================
            if (status === "success") {
                await Transaction.updateOne(
                    { refId: refid },
                    { status: "SUCCESS", vmpSignature: incomingSignature }
                );

                // [NEXUS LOG] Log Sukses
                addSystemLog(`Transaksi SUKSES: ${refid} | User: ${trx.userId}`, "SUCCESS");

                if (trx.produkInfo.type === "TOPUP") {
                    // Tambah Saldo User
                    await User.updateOne(
                        { userId: trx.userId },
                        { $inc: { saldo: trx.totalBayar, totalTransaksi: 1 } }
                    );

                    const u = await User.findOne({ userId: trx.userId });

                    sendTelegramMessage(
                        BOT_TOKEN_NEW,
                        trx.userId,
                        `🎉 *Top Up Berhasil!*\nSaldo sekarang: *Rp ${u.saldo.toLocaleString("id-ID")}*`
                    );
                } else {
                    // Kirim Produk
                    const product = await Product.findOne({ namaProduk: trx.produkInfo.namaProduk });
                    if (product) {
                        deliverProduct(trx.userId, product._id);
                    } else {
                        addSystemLog(`Produk tidak ditemukan di DB saat delivery: ${trx.produkInfo.namaProduk}`, "ERROR");
                        sendTelegramMessage(BOT_TOKEN_NEW, trx.userId, "⚠️ Produk tidak ditemukan saat pengiriman.");
                    }
                }
            }

            // ===================================================================
            //                        STATUS FAILED / EXPIRED
            // ===================================================================
            else if (status === "failed" || status === "expired") {
                await Transaction.updateOne(
                    { refId: refid },
                    { status: status.toUpperCase() }
                );

                // [NEXUS LOG] Log Gagal
                addSystemLog(`Transaksi GAGAL/EXPIRED: ${refid}`, "ERROR");

                sendTelegramMessage(
                    BOT_TOKEN_NEW,
                    trx.userId,
                    `❌ *Transaksi ${status.toUpperCase()}!*`
                );
            }

            return res.status(200).send({ status: true });
        }

        // --- LOGIKA BOT LAMA ---
        if (refid.includes(":")) {
            addSystemLog(`Callback Bot Lama diterima: ${refid}`, "INFO");
            return res.status(200).send({ status: true });
        }

        addSystemLog(`Format RefID tidak dikenal: ${refid}`, "WARN");
        return res.status(200).send({ status: true });

    } catch (err) {
        console.error("Callback Error:", err);
        // Pastikan error fatal juga masuk ke log dashboard
        addSystemLog(`Callback Exception: ${err.message}`, "ERROR");
        return res.status(200).send({ status: true });
    }
});


// ========== START SERVER ==========
app.listen(PORT, () => {
    console.log(`🚀 Callback server berjalan di port ${PORT}`);
});
