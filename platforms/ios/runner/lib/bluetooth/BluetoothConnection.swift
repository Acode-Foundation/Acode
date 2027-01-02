import CoreBluetooth

/// A connected device. Its answers don't say which request they belong to, so requests wait for their turn.
@MainActor
final class BluetoothConnection: NSObject, @preconcurrency CBPeripheralDelegate {
    typealias Answer = (Result<Data, PageAPIError>) -> Void

    static let disconnected = PageAPIError.network("The device disconnected.")

    let peripheral: CBPeripheral
    var onValue: ((_ handle: Int, _ value: Data) -> Void)?
    /// Called once, when the device is ready to use or can't be
    var onReady: ((Result<[CBService], PageAPIError>) -> Void)?
    private var undiscovered = 0
    private var characteristics: [CBCharacteristic] = []
    private var requests: [Request] = []

    init(peripheral: CBPeripheral) {
        self.peripheral = peripheral
        super.init()
        peripheral.delegate = self
    }

    var isReady: Bool { onReady == nil }

    func discover() { peripheral.discoverServices(nil) }

    func handle(of characteristic: CBCharacteristic) -> Int? {
        characteristics.firstIndex { $0 === characteristic }
    }

    func read(_ handle: Int, answer: @escaping Answer) {
        request(handle, .read, needs: .read, answer) { $0.readValue(for: $1) }
    }

    func write(_ handle: Int, value: Data, withResponse: Bool, answer: @escaping Answer) {
        if withResponse {
            request(handle, .write, needs: .write, answer) { $0.writeValue(value, for: $1, type: .withResponse) }
            return
        }
        // iOS drops a longer value without an error
        guard value.count <= peripheral.maximumWriteValueLength(for: .withoutResponse) else {
            answer(.failure(.network("The value is too long to write without a response.")))
            return
        }
        request(handle, .writeWithoutResponse, needs: .writeWithoutResponse, answer) { $0.writeValue(value, for: $1, type: .withoutResponse) }
    }

    func notify(_ handle: Int, enabled: Bool, answer: @escaping Answer) {
        request(handle, .notify, needs: [.notify, .indicate], answer) { $0.setNotifyValue(enabled, for: $1) }
    }

    /// Fails what is still waiting.
    func end() {
        peripheral.delegate = nil
        let ready = onReady
        onReady = nil
        ready?(.failure(Self.disconnected))
        let waiting = requests
        requests = []
        for request in waiting { request.answer(.failure(Self.disconnected)) }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        let services = peripheral.services ?? []
        undiscovered = services.count
        if services.isEmpty { finishDiscovery() }
        for service in services { peripheral.discoverCharacteristics(nil, for: service) }
    }

    func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        undiscovered -= 1
        if undiscovered == 0 { finishDiscovery() }
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        if requests.first?.kind == .read, requests.first?.characteristic === characteristic {
            finishRequest(error)
        } else if error == nil, let value = characteristic.value, let handle = handle(of: characteristic) {
            onValue?(handle, value)
        }
    }

    func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
        finishRequest(error)
    }

    func peripheral(_ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic, error: Error?) {
        if requests.first?.kind == .notify { finishRequest(error) }
    }

    func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        if requests.first?.kind == .writeWithoutResponse { sendNext() }
    }

    private func finishDiscovery() {
        let services = peripheral.services ?? []
        characteristics = services.flatMap { $0.characteristics ?? [] }
        let ready = onReady
        onReady = nil
        ready?(.success(services))
    }

    private func request(
        _ handle: Int, _ kind: Request.Kind, needs properties: CBCharacteristicProperties,
        _ answer: @escaping Answer, send: @escaping (CBPeripheral, CBCharacteristic) -> Void
    ) {
        guard characteristics.indices.contains(handle) else { answer(.failure(Self.disconnected)); return }
        let characteristic = characteristics[handle]
        guard !characteristic.properties.isDisjoint(with: properties) else {
            answer(.failure(.init(name: "NotSupportedError", message: "The characteristic doesn't support this.")))
            return
        }
        requests.append(Request(kind: kind, characteristic: characteristic, send: send, answer: answer))
        if requests.count == 1 { sendNext() }
    }

    private func sendNext() {
        guard let request = requests.first else { return }
        guard request.kind == .writeWithoutResponse else { request.send(peripheral, request.characteristic); return }
        // Otherwise `peripheralIsReady` sends it later
        guard peripheral.canSendWriteWithoutResponse else { return }
        request.send(peripheral, request.characteristic)
        finishRequest(nil)
    }

    private func finishRequest(_ error: Error?) {
        guard !requests.isEmpty else { return }
        let request = requests.removeFirst()
        if let error { request.answer(.failure(.network(error.localizedDescription))) }
        else { request.answer(.success(request.characteristic.value ?? Data())) }
        sendNext()
    }

    private struct Request {
        enum Kind { case read, write, writeWithoutResponse, notify }
        let kind: Kind
        let characteristic: CBCharacteristic
        let send: (CBPeripheral, CBCharacteristic) -> Void
        let answer: Answer
    }
}
