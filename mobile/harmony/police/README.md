# Police build injection slot (HarmonyOS)

English | [中文](README.zh.md)

This directory is the landing slot for the police overlay; the public repository keeps only this note and .gitignore, with no implementation files.

- Injector: overlay/inject.mjs in the private repository deepseek-harness-plus-police (design doc §2.2/§5.3).
- Injected content: the harmony-cert DevEco local module (HUKS client certificate), implementing the CertPort interface (../entry/src/main/ets/bridge/NativePorts.ets), registered into PortRegistry.certPort through a local module dependency.
- The P1 public skeleton implements BiometricPort (userAuth ATL3) and the Push Kit PushProvider (pushService.getToken); the police overlay turns the offline-cache Config off, and the HUKS private-key user-authentication binding shares one authentication window with the biometric lock.
- Once registered, cert.available / cert.signChallenge / cert.login take effect; the un-injected public build's dispatcher returns unsupported (the contract's closed error-code set, no empty implementation).
- Edition switch: the police build injects DefaultAppPort's edition as police (build-time buildProfileFields or overlay source replacement), and app.getInfo then returns edition:"police".
- Contract version alignment: the injection script pins a public-repository commit, and the bridgeProtocolVersion handshake guarantees rejection on mismatch (design doc §9 risk 10).
