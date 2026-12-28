package online.glauxtools.athenes

import android.view.MotionEvent

/**
 * Botão da caneta = borracha.
 *
 * O site já separa caneta (pointerType "pen") de dedo ("touch"). O que ele não recebe é o botão: com a caneta
 * encostada na tela, o navegador do Android informa sempre "botão esquerdo" (crbug.com/816504) e, com o botão
 * apertado, ainda usa o movimento para selecionar texto. A exceção é a ponta de borracha (TOOL_TYPE_ERASER), que
 * chega ao site como buttons 32. Por isso, enquanto o botão está apertado, a caneta é entregue como borracha:
 * vale para o traço inteiro ou só para o trecho em que o botão ficou apertado.
 */
internal object CanetaBorracha {
    /** Qualquer botão da caneta apaga (há canetas com dois). BUTTON_SECONDARY é o código dos Android antigos. */
    private const val BOTOES = MotionEvent.BUTTON_STYLUS_PRIMARY or MotionEvent.BUTTON_STYLUS_SECONDARY or
        MotionEvent.BUTTON_SECONDARY or MotionEvent.BUTTON_TERTIARY

    /** Aparelhos Samsung mandam o toque com o botão apertado em ações próprias, que o Android não repassa às telas. */
    private fun acaoComum(acao: Int): Int? = when (acao) {
        211 -> MotionEvent.ACTION_DOWN
        212 -> MotionEvent.ACTION_UP
        213 -> MotionEvent.ACTION_MOVE
        214 -> MotionEvent.ACTION_CANCEL
        else -> null
    }

    /** O mesmo evento, ou null quando não há nada a trocar (dedo, mouse, caneta sem botão, ponta de borracha). */
    fun traduzir(ev: MotionEvent): MotionEvent? {
        val daSamsung = acaoComum(ev.actionMasked)
        if (daSamsung == null) {
            if (ev.buttonState and BOTOES == 0) return null
            if ((0 until ev.pointerCount).none { ev.getToolType(it) == MotionEvent.TOOL_TYPE_STYLUS }) return null
        }

        val dedos = Array(ev.pointerCount) { i ->
            MotionEvent.PointerProperties().also {
                ev.getPointerProperties(i, it)
                if (it.toolType == MotionEvent.TOOL_TYPE_STYLUS || daSamsung != null) it.toolType = MotionEvent.TOOL_TYPE_ERASER
            }
        }
        // o evento novo nasce em coordenadas da tela e volta para as da janela: rawX/rawY continuam certos em tela dividida
        val dx = ev.rawX - ev.x
        val dy = ev.rawY - ev.y
        fun pontos(h: Int) = Array(ev.pointerCount) { i ->
            MotionEvent.PointerCoords().also {
                if (h < 0) ev.getPointerCoords(i, it) else ev.getHistoricalPointerCoords(i, h, it)
                it.x += dx
                it.y += dy
            }
        }

        val historico = ev.historySize
        val acao = daSamsung ?: ev.action
        val novo = MotionEvent.obtain(
            ev.downTime, if (historico > 0) ev.getHistoricalEventTime(0) else ev.eventTime, acao, ev.pointerCount,
            dedos, pontos(if (historico > 0) 0 else -1), ev.metaState, 0,
            ev.xPrecision, ev.yPrecision, ev.deviceId, ev.edgeFlags, ev.source, ev.flags
        )
        // os pontos intermediários vão junto, senão a borracha pularia trechos em movimentos rápidos
        for (h in 1 until historico) novo.addBatch(ev.getHistoricalEventTime(h), pontos(h), ev.metaState)
        if (historico > 0) novo.addBatch(ev.eventTime, pontos(-1), ev.metaState)
        novo.offsetLocation(-dx, -dy)
        return novo
    }
}
