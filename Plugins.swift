import Foundation

/// The native side of a plugin, read from UI/plugins/<id>/manifest.json.
/// The web side registers the same id with Shishi.register(). The manifest adds
/// menu bar items and names the Services the plugin answers. See PLUGINS.md.
struct PluginManifest: Decodable {
    struct MenuItem: Decodable {
        let title, command: String
        let key: String?
        /// "workspace" leaves the floating list, "window" shows Shishi as it is,
        /// and "none" runs the command in the background.
        let opens: String?
    }
    struct Menu: Decodable {
        let title: String
        let items: [MenuItem]
    }
    let id, name: String
    let menu: Menu?
    let services: [String]?

    static func isValidID(_ id: String) -> Bool {
        id.range(of: "^[a-z][a-z0-9-]{1,31}$", options: .regularExpression) != nil
    }

    /// Manifests in folder order. A folder whose manifest is missing, malformed,
    /// or names another id is skipped, so one broken plugin cannot stop the app.
    static func installed(in root: URL) -> [PluginManifest] {
        let folders = (try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: nil)) ?? []
        return folders.sorted { $0.lastPathComponent < $1.lastPathComponent }.compactMap { folder in
            guard let bytes = try? Data(contentsOf: folder.appendingPathComponent("manifest.json")),
                  let manifest = try? JSONDecoder().decode(PluginManifest.self, from: bytes),
                  manifest.id == folder.lastPathComponent, isValidID(manifest.id) else { return nil }
            return manifest
        }
    }

    /// A Service's NSUserData in Info.plist names its plugin and command as "plugin/command".
    static func service(_ userData: String?, in plugins: [PluginManifest]) -> (plugin: PluginManifest, command: String)? {
        let parts = (userData ?? "").split(separator: "/", maxSplits: 1).map(String.init)
        guard parts.count == 2, let plugin = plugins.first(where: { $0.id == parts[0] }),
              plugin.services?.contains(parts[1]) == true else { return nil }
        return (plugin, parts[1])
    }
}
