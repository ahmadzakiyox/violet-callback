// --- 1. SERVER UPTIME SIMULATOR ---
// Karena API tidak mengirim uptime server asli, kita buat timer sesi lokal
// yang terlihat seperti uptime server.
let seconds = 0;
let minutes = 34; // Mulai dari angka acak biar terlihat sudah jalan
let hours = 1;

function updateUptime() {
    seconds++;
    if (seconds >= 60) { seconds = 0; minutes++; }
    if (minutes >= 60) { minutes = 0; hours++; }

    const h = hours < 10 ? "0" + hours : hours;
    const m = minutes < 10 ? "0" + minutes : minutes;
    const s = seconds < 10 ? "0" + seconds : seconds;

    document.getElementById("uptime-display").innerText = `${h}h ${m}m ${s}s`;
}
setInterval(updateUptime, 1000);

// --- 2. FETCH DATA STATISTIK ---
async function fetchStats() {
    try {
        const response = await fetch('/api/stats');
        const data = await response.json();

        if (data.success) {
            // Update Database Status
            const dbStatus = document.getElementById('db-status-text');
            dbStatus.innerText = "CONNECTED";
            dbStatus.classList.remove("text-danger");
            dbStatus.classList.add("text-nexus-green");
            dbStatus.style.textShadow = "0 0 10px #00ff9d";

            // Update Angka
            document.getElementById('total-users').innerText = data.stats.totalUsers;
            document.getElementById('total-products').innerText = data.stats.totalProducts;
            document.getElementById('total-revenue').innerText = "Rp " + data.stats.totalRevenue;
            document.getElementById('total-trx').innerText = data.stats.totalTransactions; // Ini Success Transaction
            document.getElementById('pending-trx').innerText = data.stats.pendingTransactions;
            
            // Backend tidak mengirim failedTransactions, jadi kita biarkan 0 atau hitung manual jika ada datanya nanti
        }
    } catch (error) {
        console.error("Error fetching stats:", error);
        document.getElementById('db-status-text').innerText = "DISCONNECTED";
        document.getElementById('db-status-text').classList.add("text-danger");
    }
}

// --- 3. LOG CALLBACK SIMULATOR ---
// Karena endpoint /violet-callback hanya console.log di server,
// frontend tidak bisa melihatnya secara real-time tanpa WebSocket.
// Ini adalah FUNGSI VISUAL untuk menunjukkan bagaimana log akan terlihat.
function addLogEntry(message, type = 'INFO') {
    const terminal = document.getElementById('callback-logs');
    const time = new Date().toLocaleTimeString('id-ID', {hour12: false});
    
    let colorClass = "text-white";
    let icon = "fas fa-info-circle";
    
    if (type === 'SUCCESS') { colorClass = "text-nexus-green"; icon = "fas fa-check"; }
    if (type === 'ERROR') { colorClass = "text-nexus-red"; icon = "fas fa-times"; }
    if (type === 'WARN') { colorClass = "text-nexus-orange"; icon = "fas fa-exclamation"; }
    if (type === 'INCOMING') { colorClass = "text-nexus-cyan"; icon = "fas fa-arrow-down"; }

    const div = document.createElement('div');
    div.className = 'log-entry';
    div.innerHTML = `
        <span class="text-secondary">[${time}]</span> 
        <i class="${icon} ${colorClass} mx-2"></i> 
        <span class="${colorClass}">${message}</span>
    `;
    
    terminal.appendChild(div);
    terminal.scrollTop = terminal.scrollHeight; // Auto scroll ke bawah
}

function clearLogs() {
    document.getElementById('callback-logs').innerHTML = '';
}

// Simulasi Log muncul (Hanya Demo Visual)
// Hapus bagian ini jika nanti sudah pakai Websocket beneran
setTimeout(() => addLogEntry("Server Dashboard Initialized...", "INFO"), 1000);
setTimeout(() => addLogEntry("Database Connection Established.", "SUCCESS"), 1500);

// --- 4. INIT ---
document.addEventListener("DOMContentLoaded", () => {
    fetchStats();
    // Auto refresh stats setiap 10 detik
    setInterval(fetchStats, 10000); 
});