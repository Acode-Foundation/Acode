import CoreBluetooth

/// Finds and connects devices. iOS asks for Bluetooth when it is first used, so nothing uses it earlier.
@MainActor
final class BluetoothScanner: NSObject, @preconcurrency CBCentralManagerDelegate {
    var onFound: ((CBPeripheral, _ name: String?, _ services: [CBUUID]) -> Void)?
    var onConnected: ((CBPeripheral) -> Void)?
    var onDisconnected: ((CBPeripheral) -> Void)?
    /// Called when Bluetooth is turned off, for which iOS reports no disconnected devices
    var onUnavailable: (() -> Void)?
    /// Connections that Acode ended. iOS reports it later, when the device may be connecting again.
    private var ended: Set<UUID> = []
    private var waiting: [(PageAPIError?) -> Void] = []
    private lazy var central = CBCentralManager(
        delegate: self, queue: .main, options: [CBCentralManagerOptionShowPowerAlertKey: true])

    /// Calls back once iOS knows whether Bluetooth can be used.
    func prepare(_ completion: @escaping (PageAPIError?) -> Void) {
        waiting.append(completion)
        answerIfKnown()
    }

    func startScan() {
        central.scanForPeripherals(withServices: nil)
    }

    func stopScan() {
        onFound = nil
        if central.state == .poweredOn { central.stopScan() }
    }

    func connect(_ peripheral: CBPeripheral) { central.connect(peripheral) }

    func disconnect(_ peripheral: CBPeripheral) {
        guard central.state == .poweredOn else { return }
        if peripheral.state == .connected { ended.insert(peripheral.identifier) }
        central.cancelPeripheralConnection(peripheral)
    }

    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        answerIfKnown()
        guard central.state != .poweredOn else { return }
        ended = []
        onUnavailable?()
    }

    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi: NSNumber) {
        let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name
        let services = [CBAdvertisementDataServiceUUIDsKey, CBAdvertisementDataOverflowServiceUUIDsKey]
            .flatMap { advertisementData[$0] as? [CBUUID] ?? [] }
        onFound?(peripheral, name, services)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        ended.remove(peripheral.identifier)
        onConnected?(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        onDisconnected?(peripheral)
    }

    func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        guard ended.remove(peripheral.identifier) == nil else { return }
        onDisconnected?(peripheral)
    }

    private func answerIfKnown() {
        let problem: PageAPIError?
        switch central.state {
        case .unknown, .resetting: return
        case .poweredOn: problem = nil
        case .poweredOff: problem = .notFound("Bluetooth is off. Turn it on and try again.")
        case .unauthorized: problem = .notAllowed("Acode isn't allowed to use Bluetooth.")
        default: problem = .notFound("This device has no Bluetooth.")
        }
        let completions = waiting
        waiting = []
        for completion in completions { completion(problem) }
    }
}
