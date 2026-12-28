package online.glauxtools.athenes

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.File

/**
 * O app Android do Athenes é o próprio site (https://athenes.glauxtools.online) numa janela sem barra de navegador.
 * Atualizar o site na main atualiza o app. Aqui ficam só os ajustes que o WebView não faz sozinho:
 * janelas do login Google, downloads gerados no navegador, imprimir/Salvar como PDF, envio de arquivos,
 * teclado, botão voltar, links externos e o botão da caneta (CanetaBorracha).
 */
class MainActivity : ComponentActivity() {

    private val site: Uri = Uri.parse(BuildConfig.URL_SITE)
    private val origemSite: String get() = "${site.scheme}://${site.host}"

    private lateinit var raiz: FrameLayout
    private lateinit var web: WebView
    private lateinit var progresso: ProgressBar
    private var janela: FrameLayout? = null      // janela aberta pelo site (login Google, PDF para imprimir…)
    private var webJanela: WebView? = null
    private var aguardandoLogin = false          // login do Google aberto numa aba do Chrome, à espera da volta

    private var escolhaArquivos: ValueCallback<Array<Uri>>? = null
    private val escolherArquivos = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        escolhaArquivos?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data))
        escolhaArquivos = null
    }

    private var arquivoPendente: Triple<String, String, ByteArray>? = null
    private val pedirGravacao = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        val p = arquivoPendente; arquivoPendente = null
        if (ok && p != null) gravarEmDownloads(p.first, p.second, p.third)
        else if (p != null) aviso("Sem permissão para salvar em Downloads.")
    }

    private val principal = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)

        raiz = FrameLayout(this).apply { setBackgroundColor(COR_PAPEL) }
        web = criarWebView(principal = true)
        raiz.addView(web, FrameLayout.LayoutParams(-1, -1))
        progresso = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            progressTintList = android.content.res.ColorStateList.valueOf(COR_LARANJA)
            progressBackgroundTintList = android.content.res.ColorStateList.valueOf(Color.TRANSPARENT)
        }
        raiz.addView(progresso, FrameLayout.LayoutParams(-1, dp(3)).apply { gravity = Gravity.TOP })
        setContentView(raiz)

        // barras do sistema e teclado: a página encolhe acima do teclado (o site usa visualViewport para a faixa de blocos)
        ViewCompat.setOnApplyWindowInsetsListener(raiz) { v, insets ->
            val barras = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val teclado = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(barras.left, barras.top, barras.right, maxOf(barras.bottom, teclado.bottom))
            WindowInsetsCompat.CONSUMED
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = voltar()
        })

        // o Android pode recriar a tela antes de a página abrir: aí não há nada a restaurar e o app ficava em branco
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(urlDoIntent(intent) ?: site.toString())
        if (savedInstanceState == null && retornoDoLogin(intent) != null) aviso("O login do Google demorou demais. Tente de novo.")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        retornoDoLogin(intent)?.let { concluirLogin(it); return }
        urlDoIntent(intent)?.let { fecharJanela(); web.loadUrl(it) }
    }

    private fun urlDoIntent(i: Intent?): String? {
        val u = i?.data ?: return null
        return if (ehDoSite(u) && u.path != CAMINHO_RETORNO) u.toString() else null
    }

    // ───────────── login do Google numa aba do Chrome (vê as contas do aparelho) ─────────────
    // O WebView tem cookies próprios e não conhece as contas do Google já conectadas no aparelho (e o Google
    // não gosta de login dentro de WebView). Por isso a página de login abre numa aba do Chrome; a janela do site
    // que a pediu fica escondida, à espera. Quando o Google devolve para /oauth_callback.html, a volta chega aqui
    // (link do app verificado, ou athenesapp://oauth vindo da própria página) e é entregue na janela escondida,
    // que avisa o site como no navegador (window.opener) e se fecha.

    private fun ehLoginDoGoogle(u: Uri) = u.host == "accounts.google.com" && (u.path ?: "").startsWith("/o/oauth2")

    private fun abrirLoginNoChrome(view: WebView, u: Uri) {
        val cores = CustomTabColorSchemeParams.Builder().setToolbarColor(COR_PAPEL).setNavigationBarColor(COR_PAPEL).build()
        val aba = CustomTabsIntent.Builder().setDefaultColorSchemeParams(cores).setShowTitle(true)
            .setUrlBarHidingEnabled(true).build()
        try {
            janela?.visibility = View.GONE
            aguardandoLogin = true
            aba.launchUrl(this, u)
        } catch (_: ActivityNotFoundException) {
            // sem navegador no aparelho: o login segue dentro da janela, como antes
            aguardandoLogin = false
            janela?.visibility = View.VISIBLE
            view.loadUrl(u.toString())
        }
    }

    private fun retornoDoLogin(i: Intent?): String? {
        val u = i?.data ?: return null
        return when {
            u.scheme == "athenesapp" && u.host == "oauth" -> u.encodedQuery ?: ""
            ehDoSite(u) && u.path == CAMINHO_RETORNO -> u.encodedFragment ?: u.encodedQuery ?: ""
            else -> null
        }
    }

    private fun concluirLogin(dados: String) {
        aguardandoLogin = false
        val w = webJanela
        if (w == null) { aviso("O login do Google demorou demais. Tente de novo."); return }
        w.loadUrl("$origemSite$CAMINHO_RETORNO#$dados")
    }

    // ───────────── caneta: o botão apertado vira borracha ─────────────

    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        val borracha = CanetaBorracha.traduzir(ev) ?: return super.dispatchTouchEvent(ev)
        return try { super.dispatchTouchEvent(borracha) } finally { borracha.recycle() }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    override fun onPause() {
        super.onPause()
        CookieManager.getInstance().flush()
        web.onPause()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        // voltou da aba do Chrome sem concluir o login (fechou a aba): fecha a janela escondida e o site cancela
        if (aguardandoLogin) principal.postDelayed({ if (aguardandoLogin) { aguardandoLogin = false; fecharJanela() } }, 1500)
    }

    override fun onDestroy() {
        fecharJanela()
        web.destroy()
        super.onDestroy()
    }

    // ───────────────────────── WebView ─────────────────────────

    @SuppressLint("SetJavaScriptEnabled")
    private fun criarWebView(principal: Boolean): WebView = WebView(this).apply {
        setBackgroundColor(COR_PAPEL)
        overScrollMode = View.OVER_SCROLL_NEVER
        with(settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = false
            builtInZoomControls = false
            displayZoomControls = false
            textZoom = 100                      // a fonte do sistema não desmonta o layout das folhas
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
            // o Google recusa login em "WebView"; o app se apresenta como o Chrome do aparelho
            userAgentString = userAgentString
                .replace("; wv", "")
                .replace(Regex(" Version/\\d+(\\.\\d+)*"), "") + " AthenesApp/" + BuildConfig.VERSION_NAME
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        if (principal) {
            ligarPonte(this)
            setDownloadListener { url, ua, disposicao, mime, _ -> baixar(url, ua, disposicao, mime) }
        }
        webViewClient = ClienteWeb(principal)
        webChromeClient = ClienteChrome(principal)
    }

    private fun ligarPonte(w: WebView) {
        val origens = setOf(origemSite)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(w, "AthenesApp", origens) { _, mensagem, _, _, _ ->
                mensagem.data?.let { tratarMensagem(it) }
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(w, scriptPonte, origens)
        }
    }

    private val scriptPonte: String by lazy { assets.open("ponte.js").bufferedReader().use { it.readText() } }

    private fun ehDoSite(u: Uri?) = u != null && u.scheme == "https" && u.host == site.host
    private fun ehDoGoogle(u: Uri?): Boolean {
        val h = u?.host ?: return false
        return h == "google.com" || h.endsWith(".google.com") || h.endsWith(".gstatic.com") || h.endsWith(".googleusercontent.com")
    }

    private inner class ClienteWeb(private val principal: Boolean) : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            if (u.scheme == "about" || u.scheme == "javascript" || u.scheme == "data" || u.scheme == "blob") return false
            if (ehDoSite(u)) return false
            if (!principal && ehLoginDoGoogle(u)) { abrirLoginNoChrome(view, u); return true }
            if (!principal && ehDoGoogle(u)) return false      // login do Google segue dentro da janela
            if (request.isForMainFrame) {
                abrirFora(u)
                if (!principal && view.url.isNullOrEmpty()) fecharJanela()
                return true
            }
            return false
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            // aparelhos com WebView antigo sem script de início: injeta assim que possível
            if (principal && !WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) && ehDoSite(Uri.parse(url ?: ""))) {
                view.evaluateJavascript(scriptPonte, null)
            }
        }

        override fun onPageFinished(view: WebView, url: String?) {
            if (principal) progresso.visibility = View.GONE
            CookieManager.getInstance().flush()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (principal && request.isForMainFrame && ehDoSite(request.url)) {
                view.loadUrl("file:///android_asset/sem_conexao.html")
            }
        }
    }

    private inner class ClienteChrome(private val principal: Boolean) : WebChromeClient() {
        override fun onProgressChanged(view: WebView, novo: Int) {
            if (!principal) return
            progresso.progress = novo
            progresso.visibility = if (novo in 1..99) View.VISIBLE else View.GONE
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            fecharJanela()
            val w = criarWebView(principal = false)
            abrirJanela(w)
            (resultMsg.obj as WebView.WebViewTransport).webView = w
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) {
            if (window === webJanela) fecharJanela()
        }

        override fun onReceivedTitle(view: WebView, title: String?) {
            if (view === webJanela) janela?.findViewWithTag<TextView>("titulo")?.text = tituloDaJanela(view)
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            escolhaArquivos?.onReceiveValue(null)
            escolhaArquivos = callback
            return try {
                escolherArquivos.launch(params.createIntent().apply {
                    if (params.mode == FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    if (type.isNullOrEmpty() || type == ".*") type = "*/*"
                })
                true
            } catch (e: ActivityNotFoundException) {
                escolhaArquivos = null
                aviso("Nenhum app para escolher arquivos.")
                false
            }
        }
    }

    // ───────────────────── janela do site (popup) ─────────────────────

    private fun abrirJanela(w: WebView) {
        val barra = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(COR_PAPEL)
            setPadding(dp(14), dp(6), dp(6), dp(6))
            addView(TextView(context).apply {
                tag = "titulo"
                text = "Carregando…"
                setTextColor(COR_TINTA)
                textSize = 15f
                setTypeface(typeface, Typeface.BOLD_ITALIC)
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
            }, LinearLayout.LayoutParams(0, -2, 1f))
            addView(TextView(context).apply {
                text = "Fechar  ✕"
                setTextColor(COR_TINTA)
                textSize = 15f
                setTypeface(typeface, Typeface.BOLD)
                setPadding(dp(14), dp(10), dp(14), dp(10))
                setOnClickListener { fecharJanela() }
            })
        }
        val linha = View(this).apply { setBackgroundColor(COR_TINTA) }
        val caixa = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(COR_PAPEL)
            isClickable = true
            addView(barra, LinearLayout.LayoutParams(-1, -2))
            addView(linha, LinearLayout.LayoutParams(-1, dp(1)))
            addView(w, LinearLayout.LayoutParams(-1, 0, 1f))
        }
        val camada = FrameLayout(this).apply { addView(caixa, FrameLayout.LayoutParams(-1, -1)) }
        raiz.addView(camada, FrameLayout.LayoutParams(-1, -1))
        janela = camada
        webJanela = w
    }

    private fun tituloDaJanela(w: WebView): String {
        val u = Uri.parse(w.url ?: "")
        return when {
            ehDoGoogle(u) -> "Entrar com o Google"
            !w.title.isNullOrBlank() && w.title != "about:blank" -> w.title!!
            else -> "Athenes"
        }
    }

    private fun fecharJanela() {
        val c = janela ?: return
        val w = webJanela
        janela = null; webJanela = null; aguardandoLogin = false
        raiz.removeView(c)
        w?.let { (it.parent as? ViewGroup)?.removeView(it); it.stopLoading(); it.destroy() }
    }

    private fun voltar() {
        val w = webJanela
        when {
            w != null && w.canGoBack() -> w.goBack()
            w != null -> fecharJanela()
            web.canGoBack() -> web.goBack()
            else -> moveTaskToBack(true)
        }
    }

    // ───────────────────────── ponte com o site ─────────────────────────

    private fun tratarMensagem(json: String) {
        val m = try { JSONObject(json) } catch (e: Exception) { return }
        when (m.optString("tipo")) {
            "salvar" -> {
                val nome = m.optString("nome").ifBlank { "arquivo" }
                val mime = m.optString("mime").ifBlank { "application/octet-stream" }
                val b64 = m.optString("base64")
                Thread {
                    val bytes = try { Base64.decode(b64, Base64.DEFAULT) } catch (e: Exception) { null }
                    principal.post { if (bytes != null) salvarArquivo(nome, mime, bytes) else aviso("Arquivo inválido.") }
                }.start()
            }
            "imprimir" -> imprimir(web)
            "imprimirJanela" -> principal.postDelayed({ imprimir(webJanela ?: web) }, 150)
            "aviso" -> aviso(m.optString("texto"))
        }
    }

    private fun imprimir(w: WebView) {
        val nome = (w.title?.takeIf { it.isNotBlank() && it != "about:blank" } ?: "Athenes")
        val gerenciador = getSystemService(Context.PRINT_SERVICE) as PrintManager
        gerenciador.print(nome, w.createPrintDocumentAdapter(nome), PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build())
    }

    private fun salvarArquivo(nome: String, mime: String, bytes: ByteArray) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            arquivoPendente = Triple(nome, mime, bytes)
            pedirGravacao.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            return
        }
        gravarEmDownloads(nome, mime, bytes)
    }

    private fun gravarEmDownloads(nome: String, mime: String, bytes: ByteArray) {
        val limpo = nome.replace(Regex("[\\\\/:*?\"<>|]"), "_").take(120)
        try {
            val uri: Uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val valores = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, limpo)
                    put(MediaStore.Downloads.MIME_TYPE, mime)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Athenes")
                }
                val u = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores) ?: error("sem destino")
                contentResolver.openOutputStream(u)!!.use { it.write(bytes) }
                u
            } else {
                @Suppress("DEPRECATION")
                val pasta = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Athenes").apply { mkdirs() }
                var arq = File(pasta, limpo)
                var n = 1
                while (arq.exists()) { arq = File(pasta, limpo.substringBeforeLast('.') + " ($n)" + (if ('.' in limpo) "." + limpo.substringAfterLast('.') else "")); n++ }
                arq.writeBytes(bytes)
                FileProvider.getUriForFile(this, "$packageName.arquivos", arq)
            }
            Toast.makeText(this, "Salvo em Downloads/Athenes: $limpo", Toast.LENGTH_LONG).show()
            abrirArquivo(uri, mime)
        } catch (e: Exception) {
            aviso("Não foi possível salvar $limpo.")
        }
    }

    private fun abrirArquivo(uri: Uri, mime: String) {
        // PDF e documentos abrem direto; outros tipos (backup .json, .bib) só ficam salvos
        if (!(mime.startsWith("application/pdf") || mime.contains("word") || mime.startsWith("image/"))) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        } catch (_: ActivityNotFoundException) { }
    }

    private fun baixar(url: String, ua: String?, disposicao: String?, mime: String?) {
        val u = Uri.parse(url)
        if (u.scheme == "blob" || u.scheme == "data") {
            // caso raro: o download não passou por um link; lê o blob pela página
            web.evaluateJavascript(
                "fetch(${JSONObject.quote(url)}).then(r=>r.blob()).then(b=>{const f=new FileReader();f.onload=()=>AthenesApp.postMessage(JSON.stringify({tipo:'salvar',nome:${JSONObject.quote(URLUtil.guessFileName(url, disposicao, mime))},mime:b.type,base64:String(f.result).split(',')[1]||''}));f.readAsDataURL(b);})",
                null
            )
            return
        }
        try {
            val nome = URLUtil.guessFileName(url, disposicao, mime)
            val pedido = DownloadManager.Request(u).apply {
                setMimeType(mime)
                addRequestHeader("User-Agent", ua)
                CookieManager.getInstance().getCookie(url)?.let { addRequestHeader("Cookie", it) }
                setTitle(nome)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, "Athenes/$nome")
            }
            (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(pedido)
            Toast.makeText(this, "Baixando $nome…", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            abrirFora(u)
        }
    }

    private fun abrirFora(u: Uri) {
        try {
            val i = if (u.scheme == "intent") Intent.parseUri(u.toString(), Intent.URI_INTENT_SCHEME) else Intent(Intent.ACTION_VIEW, u)
            startActivity(i.addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: Exception) {
            aviso("Nenhum app para abrir este link.")
        }
    }

    private fun aviso(texto: String) {
        if (texto.isNotBlank()) Toast.makeText(this, texto, Toast.LENGTH_LONG).show()
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        private val COR_PAPEL = Color.parseColor("#FBF7EE")
        private val COR_TINTA = Color.parseColor("#26324A")
        private val COR_LARANJA = Color.parseColor("#F5A15F")
        private const val CAMINHO_RETORNO = "/oauth_callback.html"
    }
}
