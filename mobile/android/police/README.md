# Police build injection slot (Android)

English | [中文](README.zh.md)

This directory is the landing slot for the police overlay; the public repository keeps only this note and .gitignore, with no implementation files.

- Injector: overlay/inject.mjs in the private repository deepseek-harness-plus-police (design doc §2.2/§5.3).
- Injected content: the android-cert native module (KeyStore client certificate + TLS mutual authentication), implementing the CertPort interface (../app/src/main/java/com/deepseek/dshplus/shell/NativePorts.kt), registered into PortRegistry.certPort through Gradle includeBuild / source-set injection.
- The P1 public skeleton implements BiometricPort (Class 3 strong biometrics) and the FCM PushProvider; the police overlay additionally injects the HMS Push Kit provider (domestic priority, design decision D), turns the offline-cache Config off, and binds setUserAuthenticationRequired on the private key to share one authentication window with the biometric lock.
- Once registered, cert.available / cert.signChallenge / cert.login take effect; the un-injected public build's dispatcher returns unsupported (the contract's closed error-code set, no empty implementation).
- Edition switch: the police build injects BuildConfig.EDITION with -Pdsh.edition=police, and app.getInfo then returns edition:"police".
- Contract version alignment: the injection script pins a public-repository commit, and the bridgeProtocolVersion handshake guarantees rejection on mismatch (design doc §9 risk 10).
