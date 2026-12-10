# Police build injection slot (iOS)

English | [中文](README.zh.md)

This directory is the landing slot for the police overlay; the public repository keeps only this note and .gitignore, with no implementation files.

- Injector: overlay/inject.mjs in the private repository deepseek-harness-plus-police (design doc §2.2/§5.3).
- Injected content: the ios-cert local Swift Package (SecIdentity + Keychain client certificate), implementing the CertPort protocol (../DshShell/NativePorts.swift), registered into PortRegistry.certPort through an Xcode local Package reference.
- The P1 public skeleton implements BiometricPort (LAContext) and the APNs PushProvider; the police overlay turns the offline-cache Config off, and SecIdentity private-key use requires biometric authentication, sharing one authentication window with the biometric lock.
- Once registered, cert.available / cert.signChallenge / cert.login take effect; the un-injected public build's dispatcher returns unsupported (the contract's closed error-code set, no empty implementation).
- Edition switch: the police build sets Info.plist DSHEdition to police, and app.getInfo then returns edition:"police".
- Contract version alignment: the injection script pins a public-repository commit, and the bridgeProtocolVersion handshake guarantees rejection on mismatch (design doc §9 risk 10).
