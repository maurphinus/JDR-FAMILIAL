"""HTTPS privé, avec une seule autorité locale à importer sur les appareils."""
import ipaddress
import os
from pathlib import Path
import ssl
import subprocess
import tempfile


def private_tls(address, directory=None):
    """Génère le certificat serveur pour l'IP actuelle; conserve l'AC privée."""
    ip = ipaddress.IPv4Address(address)
    if ip.is_unspecified or ip.is_multicast or not (ip.is_private or ip.is_loopback):
        raise ValueError("Choisis une adresse IPv4 privée du réseau familial.")
    folder = Path(directory or Path.home() / ".local/share/jdr-table/tls").expanduser().resolve()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    folder.chmod(0o700)
    ca_key, ca = folder / "ca.key", folder / "ca.pem"
    public = folder / "JDR-local.crt"

    def openssl(*args):
        try:
            subprocess.run(["openssl", *map(str, args)], check=True,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        except FileNotFoundError as exc:
            raise RuntimeError("OpenSSL est nécessaire pour créer le certificat local.") from exc
        except subprocess.CalledProcessError as exc:
            raise RuntimeError("OpenSSL : " + exc.stderr.decode(errors="replace").strip()[-500:]) from exc

    if ca.exists() != ca_key.exists():
        raise RuntimeError("Autorité locale incomplète. Ne pas recréer une clé sans retirer l'ancien certificat des appareils.")
    if not ca.exists():
        with tempfile.TemporaryDirectory(dir=folder) as tmp:
            t = Path(tmp)
            openssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256",
                    "-days", "3650", "-subj", "/CN=JDR familial - autorite locale",
                    "-addext", "basicConstraints=critical,CA:TRUE,pathlen:0",
                    "-addext", "keyUsage=critical,keyCertSign,cRLSign",
                    "-keyout", t / "ca.key", "-out", t / "ca.pem")
            (t / "ca.key").chmod(0o600)
            os.replace(t / "ca.key", ca_key)
            os.replace(t / "ca.pem", ca)
    ca_key.chmod(0o600)
    # Certificat d'autorité public (DER) pour l'import Android et les navigateurs.
    openssl("x509", "-in", ca, "-outform", "DER", "-out", public)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        t = Path(tmp)
        key, csr, cert = t / "server.key", t / "server.csr", t / "server.pem"
        names = ["DNS:localhost", "IP:127.0.0.1"]
        if str(ip) != "127.0.0.1":
            names.append("IP:" + str(ip))
        ext = t / "extensions.cnf"
        ext.write_text("[server]\nbasicConstraints=critical,CA:FALSE\n"
                       "keyUsage=critical,digitalSignature,keyEncipherment\n"
                       "extendedKeyUsage=serverAuth\n"
                       "subjectAltName=" + ",".join(names) + "\n")
        openssl("req", "-new", "-newkey", "rsa:2048", "-nodes", "-sha256",
                "-subj", "/CN=JDR familial local", "-keyout", key, "-out", csr)
        openssl("x509", "-req", "-in", csr, "-CA", ca, "-CAkey", ca_key,
                "-set_serial", "0x" + os.urandom(16).hex(),
                "-days", "365", "-sha256", "-extfile", ext, "-extensions", "server", "-out", cert)
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.minimum_version = ssl.TLSVersion.TLSv1_2
        context.load_cert_chain(cert, key)
    # Le certificat et sa clé serveur sont déjà en mémoire; la clé d'autorité
    # n'est jamais servie ni copiée dans le dépôt.
    return context, public
