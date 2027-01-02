import CoreBluetooth
import UIKit

/// Shows the nearby devices that a page looks for, and lets the user choose one.
@MainActor
final class BluetoothDevicePicker: UITableViewController, UIAdaptivePresentationControllerDelegate {
    struct Device {
        let peripheral: CBPeripheral
        let name: String?
    }

    private let siteName: String
    private var onChoice: ((Device?) -> Void)?
    private var devices: [Device] = []

    init(siteName: String, onChoice: @escaping (Device?) -> Void) {
        self.siteName = siteName
        self.onChoice = onChoice
        super.init(style: .insetGrouped)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func viewDidLoad() {
        super.viewDidLoad()
        title = "Bluetooth"
        navigationItem.leftBarButtonItem = UIBarButtonItem(barButtonSystemItem: .cancel, target: self, action: #selector(cancel))
        let progress = UIActivityIndicatorView(style: .medium)
        progress.startAnimating()
        navigationItem.rightBarButtonItem = UIBarButtonItem(customView: progress)
    }

    func present(from presenter: UIViewController) {
        let navigation = UINavigationController(rootViewController: self)
        navigation.sheetPresentationController?.detents = [.medium(), .large()]
        navigation.presentationController?.delegate = self
        presenter.present(navigation, animated: true)
    }

    func show(_ device: Device) {
        if let index = devices.firstIndex(where: { $0.peripheral.identifier == device.peripheral.identifier }) {
            guard let name = device.name, devices[index].name != name else { return }
            devices[index] = device
        } else {
            devices.append(device)
        }
        tableView.reloadData()
    }

    @objc func cancel() { finish(nil) }

    func presentationControllerDidDismiss(_ presentationController: UIPresentationController) { finish(nil) }

    override func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int { devices.count }

    override func tableView(_ tableView: UITableView, titleForHeaderInSection section: Int) -> String? {
        "\(siteName) wants to connect to a Bluetooth device"
    }

    override func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        let cell = UITableViewCell(style: .default, reuseIdentifier: nil)
        cell.textLabel?.text = devices[indexPath.row].name ?? "Unnamed device"
        return cell
    }

    override func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        finish(devices[indexPath.row])
    }

    private func finish(_ device: Device?) {
        guard let onChoice else { return }
        self.onChoice = nil
        if presentingViewController != nil { dismiss(animated: true) }
        onChoice(device)
    }
}
