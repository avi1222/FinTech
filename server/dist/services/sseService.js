const clients = new Map();
export function registerSseClient(client) {
    clients.set(client.id, client);
}
export function unregisterSseClient(id) {
    clients.delete(id);
}
export function broadcastEvent(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of clients.values()) {
        try {
            client.res.write(payload);
        }
        catch {
            clients.delete(client.id);
        }
    }
}
export function getSseClientCount() {
    return clients.size;
}
