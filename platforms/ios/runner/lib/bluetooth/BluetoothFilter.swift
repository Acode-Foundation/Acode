import CoreBluetooth

/// A device that a page looks for, which has everything that the filter names
struct BluetoothFilter {
    let services: [CBUUID]
    let name: String?
    let namePrefix: String?

    /// Fails without full UUIDs, as `CBUUID` ends the app if it can't read one.
    init?(_ filter: [String: Any]) {
        let uuids = filter["services"] as? [String] ?? []
        guard uuids.allSatisfy({ UUID(uuidString: $0) != nil }) else { return nil }
        services = uuids.map(CBUUID.init(string:))
        name = filter["name"] as? String
        namePrefix = filter["namePrefix"] as? String
    }

    func matches(name deviceName: String?, services deviceServices: [CBUUID]) -> Bool {
        services.allSatisfy(deviceServices.contains)
            && (name == nil || name == deviceName)
            && (namePrefix == nil || deviceName?.hasPrefix(namePrefix!) == true)
    }
}
