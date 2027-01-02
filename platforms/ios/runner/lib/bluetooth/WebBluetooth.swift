import CoreBluetooth
import UIKit

/// The native side of `navigator.bluetooth`. A page reaches only the devices that the user chose for it.
@MainActor
final class WebBluetooth: PageAPI {
    private static let connectTimeout = Duration.seconds(30)
    private let presenter: () -> UIViewController?
    private lazy var scanner = createScanner()
    private var peripherals: [String: CBPeripheral] = [:]
    private var connections: [String: BluetoothConnection] = [:]
    private var onEnd: [String: () -> Void] = [:]
    private var picker: BluetoothDevicePicker?
    /// Counts the pages, so that an answer for an earlier one doesn't show the devices to the next
    private var pageCount = 0

    init(presenter: @escaping () -> UIViewController?) { self.presenter = presenter }

    func handle(_ action: String, _ request: PageRequest) {
        let device = request.text("device")
        switch action {
        case "availability": checkAvailability(request)
        case "requestDevice": requestDevice(request)
        case "connect": connect(device, request)
        case "disconnect": end(device); request.reply()
        default: access(action, request)
        }
    }

    func close() {
        pageCount += 1
        endAll()
        peripherals = [:]
    }

    private func endAll() {
        picker?.cancel()
        for id in connections.keys { end(id) }
    }

    /// Checking would ask for the permission, which only `requestDevice` may do.
    private func checkAvailability(_ request: PageRequest) {
        guard CBCentralManager.authorization != .notDetermined else { request.reply(); return }
        scanner.prepare { request.reply($0 == nil) }
    }

    private func requestDevice(_ request: PageRequest) {
        let wanted = request.params["filters"] as? [[String: Any]] ?? []
        let filters = wanted.compactMap(BluetoothFilter.init)
        guard filters.count == wanted.count else {
            request.reject(.init(name: "SyntaxError", message: "A filter has a service without a full UUID."))
            return
        }
        let page = pageCount
        scanner.prepare { [weak self] problem in
            guard let self, self.pageCount == page else { return }
            if let problem { request.reject(problem); return }
            self.picker?.cancel()
            guard let presenter = self.presenter(), presenter.presentedViewController == nil else {
                request.reject(.notAllowed("The devices can't be shown right now."))
                return
            }
            self.showPicker(from: presenter, filters, request)
        }
    }

    private func showPicker(from presenter: UIViewController, _ filters: [BluetoothFilter], _ request: PageRequest) {
        let picker = BluetoothDevicePicker(siteName: request.page.name) { [weak self] device in
            guard let self else { return }
            self.picker = nil
            self.scanner.stopScan()
            guard let device else { request.reject(.notFound("The user chose no device.")); return }
            request.reply(self.remember(device))
        }
        self.picker = picker
        scanner.onFound = { [weak picker] peripheral, name, services in
            guard filters.isEmpty || filters.contains(where: { $0.matches(name: name, services: services) }) else { return }
            picker?.show(.init(peripheral: peripheral, name: name))
        }
        scanner.startScan()
        picker.present(from: presenter)
    }

    /// Pages get an ID of their own, as iOS gives every page in Acode the same one.
    private func remember(_ device: BluetoothDevicePicker.Device) -> [String: Any] {
        let known = peripherals.first { $0.value.identifier == device.peripheral.identifier }?.key
        let id = known ?? UUID().uuidString.lowercased()
        peripherals[id] = device.peripheral
        var result = ["id": id]
        result["name"] = device.name
        return result
    }

    private func connect(_ id: String, _ request: PageRequest) {
        guard let peripheral = peripherals[id] else {
            request.reject(.notFound("The user hasn't chosen this device."))
            return
        }
        end(id)
        let connection = BluetoothConnection(peripheral: peripheral)
        connection.onReady = { [unowned connection] result in
            request.settle(result.map { services in services.map { Self.describe($0, connection) } })
        }
        connection.onValue = { handle, value in
            request.sendEvent(["event": "value", "device": id, "characteristic": handle, "value": value.base64EncodedString()])
        }
        connections[id] = connection
        onEnd[id] = { request.sendEvent(["event": "disconnected", "device": id]) }
        scanner.connect(peripheral)
        // iOS itself would wait forever
        Task { [weak self, weak connection] in
            try? await Task.sleep(for: Self.connectTimeout)
            guard let self, let connection, !connection.isReady, self.connections[id] === connection else { return }
            self.end(id)
        }
    }

    /// Reports the end only of a complete connection, as an incomplete one fails instead.
    private func end(_ id: String) {
        guard let connection = connections.removeValue(forKey: id) else { return }
        let report = onEnd.removeValue(forKey: id)
        let wasReady = connection.isReady
        scanner.disconnect(connection.peripheral)
        connection.end()
        if wasReady { report?() }
    }

    private func access(_ action: String, _ request: PageRequest) {
        guard let connection = connections[request.text("device")] else {
            request.reject(BluetoothConnection.disconnected)
            return
        }
        let handle = request.params["characteristic"] as? Int ?? -1
        let done: BluetoothConnection.Answer = { request.settle($0.map { _ in true }) }
        switch action {
        case "read": connection.read(handle) { request.settle($0.map { $0.base64EncodedString() }) }
        case "write":
            let value = Data(base64Encoded: request.text("value")) ?? Data()
            connection.write(handle, value: value, withResponse: request.params["withResponse"] as? Bool ?? true, answer: done)
        case "notify": connection.notify(handle, enabled: request.params["enabled"] as? Bool ?? false, answer: done)
        default: print("[WebBluetooth] Unknown action: \(action)")
        }
    }

    private func createScanner() -> BluetoothScanner {
        let scanner = BluetoothScanner()
        scanner.onConnected = { [weak self] peripheral in self?.connection(of: peripheral)?.value.discover() }
        scanner.onDisconnected = { [weak self] peripheral in
            guard let self, let id = self.connection(of: peripheral)?.key else { return }
            self.end(id)
        }
        scanner.onUnavailable = { [weak self] in self?.endAll() }
        return scanner
    }

    private func connection(of peripheral: CBPeripheral) -> (key: String, value: BluetoothConnection)? {
        connections.first { $0.value.peripheral === peripheral }
    }

    private static func describe(_ service: CBService, _ connection: BluetoothConnection) -> [String: Any] {
        let characteristics = (service.characteristics ?? []).map { characteristic -> [String: Any] in
            [
                "uuid": characteristic.uuid.fullString, "handle": connection.handle(of: characteristic) ?? -1,
                "properties": characteristic.properties.rawValue,
            ]
        }
        return ["uuid": service.uuid.fullString, "isPrimary": service.isPrimary, "characteristics": characteristics]
    }
}

extension CBUUID {
    /// iOS shortens the UUIDs that the Bluetooth standard assigns, such as `180D`, but pages compare complete ones.
    var fullString: String {
        let text = uuidString.lowercased()
        guard text.count < 36 else { return text }
        return String(repeating: "0", count: 8 - text.count) + text + "-0000-1000-8000-00805f9b34fb"
    }
}
