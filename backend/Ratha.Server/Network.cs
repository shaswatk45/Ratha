using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text.Json;
using System.Text.RegularExpressions;
using Ratha.Core;

namespace Ratha.Server;

public sealed record LanAddress(string Name, string Address);

/// <summary>LAN discovery and the self-signed certificate a phone needs for WebXR and camera access.</summary>
public static partial class Network
{
    private sealed record SavedCert(string Key, string Cert, string[] Ips);

    [GeneratedRegex("vEthernet|WSL|VirtualBox|VMware|Hyper-V|Loopback|docker|vmnet|utun|tailscale", RegexOptions.IgnoreCase)]
    private static partial Regex VirtualAdapter();

    /// <summary>IPv4 addresses of the real network adapters, the likeliest Wi-Fi address first.</summary>
    public static LanAddress[] LanAddresses() =>
    [
        .. NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up && !VirtualAdapter().IsMatch(n.Name + " " + n.Description))
            .SelectMany(n => n.GetIPProperties().UnicastAddresses
                .Where(a => a.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(a.Address))
                .Select(a => new LanAddress(n.Name, a.Address.ToString())))
            .OrderBy(a => a.Address.StartsWith("192.168.") ? 0 : a.Address.StartsWith("10.") ? 1 : 2)
    ];

    /// <summary>Loads data/cert.json (shared with the Node backend) or creates it when the LAN address changed.</summary>
    public static X509Certificate2 Certificate(string file, string[] ips)
    {
        SavedCert? saved = File.Exists(file) ? JsonSerializer.Deserialize<SavedCert>(File.ReadAllText(file), Json.Options) : null;
        if (saved == null || !ips.All(saved.Ips.Contains))
        {
            saved = Generate(ips);
            File.WriteAllText(file, JsonSerializer.Serialize(saved, Json.Options));
        }
        using var pem = X509Certificate2.CreateFromPem(saved.Cert, saved.Key);
        return new X509Certificate2(pem.Export(X509ContentType.Pfx));   // Windows TLS cannot use a key loaded straight from PEM
    }

    private static SavedCert Generate(string[] ips)
    {
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest("CN=ratha.local, O=RATHA Training Lab", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var names = new SubjectAlternativeNameBuilder();
        names.AddDnsName("localhost");
        names.AddIpAddress(IPAddress.Loopback);
        foreach (var ip in ips) names.AddIpAddress(IPAddress.Parse(ip));
        req.CertificateExtensions.Add(names.Build());
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(825));
        return new SavedCert(rsa.ExportPkcs8PrivateKeyPem(), cert.ExportCertificatePem(), ips);
    }
}
