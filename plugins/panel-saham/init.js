// SAHAM-Intelligence Right Panel Plugin
// Displays stock candidates ranking table in OpenCode Desktop

module.exports = function(ctx) {
    const Layout = ctx.GetService("Layout");
    const Server = ctx.GetService("Server");
    const Commands = ctx.GetService("Commands");
    
    const getColor = (name) => {
        const colors = {
            base: "#0a0a0a", surface: "#1a1a1a", surface1: "#252525",
            border: "#3a3a3a", text: "#e0e0e0", textWeak: "#a0a0a0",
            accent: "#FF7A1A", success: "#22c55e", warning: "#eab308",
            danger: "#ef4444", info: "#3b82f6"
        };
        return colors[name] || colors.text;
    };
    
    let state = {
        status: 'STOPPED',
        market: 'CLOSED',
        dataStatus: 'HISTORICAL',
        lastUpdate: null,
        lastCycle: null
    };
    
    let cachedRankings = [];
    let refreshTimer = null;
    
    const DB_PATH = "C:/Users/Wigny/saham-intelligence/data/saham_intelligence.db";
    
    const fetchRankings = async () => {
        try {
            // Read from SQLite file
            const sqlite3 = require('better-sqlite3');
            const db = new sqlite3(DB_PATH);
            
            const rows = db.prepare(`
                SELECT symbol, buy_price, sell_price, lot_buy, lot_sell, accuracy, composite_score
                FROM rankings 
                WHERE status = "ACTIVE" 
                ORDER BY rank ASC 
                LIMIT 20
            `).all();
            
            cachedRankings = rows.map(r => ({
                symbol: r.symbol,
                buy_price: r.buy_price || 0,
                sell_price: r.sell_price || 0,
                lot_buy: r.lot_buy,
                lot_sell: r.lot_sell,
                accuracy: r.accuracy || 'BELUM TERUKUR',
                score: r.composite_score || 0
            }));
            
            db.close();
            return rows;
        } catch(e) {
            console.error('Failed to fetch rankings:', e.message);
            return [];
        }
    };
    
    const fetchSupervisorStatus = async () => {
        try {
            const sqlite3 = require('better-sqlite3');
            const db = new sqlite3(DB_PATH);
            
            const row = db.prepare(`
                SELECT value FROM supervisor_state WHERE key = 'supervisor_status'
            `).get();
            
            if (row) {
                state = JSON.parse(row.value);
            }
            
            db.close();
        } catch(e) {
            state.status = 'STOPPED';
        }
    };
    
    const checkMarketStatus = () => {
        const now = new Date();
        const wib = new Date(now.toLocaleString("en-US", {timeZone: "Asia/Jakarta"}));
        const day = wib.getDay();
        const hour = wib.getHours();
        const minute = wib.getMinutes();
        
        const isWeekend = day === 0 || day === 6;
        const isMarketHours = (hour > 9 || (hour === 9 && minute >= 0)) && (hour < 16 || (hour === 15 && minute < 30));
        const isOpen = !isWeekend && isMarketHours;
        
        state.market = isOpen ? 'OPEN' : 'CLOSED';
        state.dataStatus = isOpen ? 'LIVE' : 'HISTORICAL';
        state.lastUpdate = wib.toISOString();
    };
    
    const SahamPanel = () => {
        checkMarketStatus();
        
        return ui.col({ w: "full", px: 16, py: 12, fill: getColor("surface") }, [
            // Header
            ui.frame({
                direction: "row", gap: 16, align: "center",
                px: 12, py: 8,
                fill: getColor("surface1"), 
                border: getColor("border"), borderWidth: 1
            }, [
                ui.text("SAHAM-INTELLIGENCE", { size: 16, weight: "semibold", color: getColor("text") }),
                ui.Spacer(),
                ui.text(`STATUS: ${state.status}`, { size: 12, weight: "medium", 
                    color: state.status === 'RUNNING' ? getColor('success') : getColor('warning') }),
                ui.text(`MARKET: ${state.market}`, { size: 12, color: getColor("textWeak") }),
                ui.text(`DATA: ${state.dataStatus}`, { size: 12, color: getColor("textWeak") })
            ]),
            
            // Table Header
            ui.frame({
                direction: "row", gap: 0, px: 12, py: 8,
                fill: getColor("surface1"),
                border: getColor("border"), borderWidth: 1
            }, [
                ui.text("SAHAM ", { size: 13, weight: "semibold", color: getColor("text"), width: 60 }),
                ui.text("HARGA BELI ", { size: 13, weight: "semibold", color: getColor("text"), width: 120, textAlign: "center" }),
                ui.text("LOT BELI ", { size: 13, weight: "semibold", color: getColor("text"), width: 80, textAlign: "center" }),
                ui.text("HARGA JUAL ", { size: 13, weight: "semibold", color: getColor("text"), width: 120, textAlign: "center" }),
                ui.text("LOT JUAL ", { size: 13, weight: "semibold", color: getColor("text"), width: 80, textAlign: "center" }),
                ui.text("AKURAT", { size: 13, weight: "semibold", color: getColor("text"), width: 100, textAlign: "center" })
            ]),
            
            // Table Body - Monospace for alignment
            ui.frame({
                direction: "col", gap: 0,
                fill: getColor("surface"),
                maxHeight: 300,
                overflow: "auto"
            }, [
                ...cachedRankings.map((r, idx) => {
                    const isTop = idx < 5;
                    const buyLot = r.lot_buy || '—';
                    const sellLot = r.lot_sell || '—';
                    
                    return ui.frame({
                        direction: "row", gap: 0, px: 12, py: 6,
                        bg: isTop ? getColor("accent") : "transparent",
                        border: idx < cachedRankings.length - 1 ? getColor("border") : "transparent",
                        borderWidth: 1
                    }, [
                        ui.text(`${r.symbol} `, { size: 13, color: isTop ? getColor("text") : getColor("text"), width: 60, fontFamily: "monospace" }),
                        ui.text(`${String(r.buy_price).padStart(10)} `, { size: 13, color: getColor("text"), width: 120, textAlign: "center", fontFamily: "monospace" }),
                        ui.text(`${String(buyLot).padStart(8)} `, { size: 13, color: getColor("text"), width: 80, textAlign: "center", fontFamily: "monospace" }),
                        ui.text(`${String(r.sell_price).padStart(10)} `, { size: 13, color: getColor("text"), width: 120, textAlign: "center", fontFamily: "monospace" }),
                        ui.text(`${String(sellLot).padStart(8)} `, { size: 13, color: getColor("text"), width: 80, textAlign: "center", fontFamily: "monospace" }),
                        ui.text(`${r.accuracy} `, { size: 12, color: getColor("textWeak"), width: 100, textAlign: "center", fontFamily: "monospace" })
                    ]);
                }),
                ...(cachedRankings.length === 0 ? [
                    ui.frame({
                        direction: "row", gap: 0, px: 12, py: 20,
                        fill: getColor("surface")
                    }, [
                        ui.text("BELUM ADA KANDIDAT YANG MEMENUHI KRITERIA.", { size: 12, color: getColor("textWeak") })
                    ])
                ] : [])
            ]),
            
            // Footer with last update
            ui.frame({
                direction: "row", gap: 16, align: "center",
                px: 12, py: 8
            }, [
                ui.text("Last Update: ", { size: 11, color: getColor("textWeak") }),
                ui.text(state.lastUpdate || "—", { size: 11, color: getColor("textWeak") })
            ])
        ]);
    };
    
    // Add panel to RIGHT side
    Layout.AddPanel({
        id: "saham-intelligence-panel",
        title: "SAHAM-INTELLIGENCE",
        render: SahamPanel,
        icon: "trending-up",
        order: 5,  // High priority, near top
        resizable: true
    });
    
    // Auto-refresh every 5 minutes
    const startRefresh = () => {
        if (refreshTimer) clearInterval(refreshTimer);
        refreshTimer = setInterval(async () => {
            await fetchSupervisorStatus();
            await fetchRankings();
        }, 300000);
    };
    
    // Start refresh
    startRefresh();
    
    // Initial load
    (async () => {
        await fetchSupervisorStatus();
        await fetchRankings();
    })();
    
    // Add command to manually refresh
    Commands?.Add?.({
        id: "saham-intelligence.refresh",
        title: "Refresh SAHAM Panel",
        run: async () => {
            await fetchSupervisorStatus();
            await fetchRankings();
        }
    });
    
    // Expose API for other plugins
    return {
        refresh: async () => {
            await fetchSupervisorStatus();
            await fetchRankings();
        },
        getStatus: () => ({ ...state, rankings: cachedRankings.length })
    };
};