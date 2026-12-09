# Athenes para Android (app que abre o site)

O app é o próprio site `https://athenes.glauxtools.online` numa janela sem barra de navegador.
Tudo o que entra na `main` e vai para o site aparece no app, sem gerar APK novo.

Só é preciso gerar outro APK quando este código (pasta `android-web/`) mudar.

## O que o app faz além de abrir o site

- Login do Google numa janela própria (o site abre um pop-up; o app mostra com barra "Fechar").
- Downloads gerados no navegador (DOCX, pacote .json, backup, CSV…) vão para `Downloads/Athenes`.
- "Exportar PDF" abre o "Salvar como PDF" do Android.
- Envio de arquivos (imagens, PDFs, .bib) pelo seletor do Android.
- A página encolhe acima do teclado; o botão voltar volta no site ou fecha a janela aberta.
- Links de outros sites abrem no navegador. Sem internet, mostra uma tela "Sem conexão".
- A página recebe a classe `ath-app-android` no `<html>`, para ajustes de CSS só no app.

A ponte com o site está em `app/src/main/assets/ponte.js`.

## Gerar o APK

Precisa do Android SDK (plataforma 35) e de `keystore.properties` nesta pasta (fora do Git):

```
storeFile=athenes-web.jks
storePassword=...
keyAlias=athenes
keyPassword=...
```

```
gradle assembleRelease
```

O APK sai em `app/build/outputs/apk/release/app-release.apk`.

**Guarde `athenes-web.jks` e a senha.** Toda atualização do app precisa ser assinada com a mesma chave;
sem ela, quem já instalou precisa desinstalar para instalar a versão nova.

Pacote: `online.glauxtools.athenes` (diferente do app nativo da pasta `android/`, `com.athenes.app`; os dois podem ficar instalados juntos).
