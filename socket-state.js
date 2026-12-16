// Baileys v7: sock.ws is an AbstractSocketClient wrapper. It has NO
// readyState property (that lives on ws.socket), so checking
// sock.ws.readyState === 1 always failed and every online paired user
// was counted as offline (online:0, .follow "no paired user online").
// The wrapper exposes isOpen/isClosed/isClosing/isConnecting getters.
function isSocketOpen(sock) {
    if (!sock || !sock.user || !sock.user.id) return false;
    const ws = sock.ws;
    if (!ws) return false;
    if (ws.isOpen === true) return true;
    if (ws.readyState === 1) return true;
    if (ws.socket && ws.socket.readyState === 1) return true;
    return false;
}
module.exports = { isSocketOpen };
