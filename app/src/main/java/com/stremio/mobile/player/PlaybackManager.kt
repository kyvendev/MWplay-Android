package com.stremio.mobile.player

import android.content.Context
import android.net.Uri
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

data class PlaybackState(val activeUri:String?=null,val title:String?=null,val isPlaying:Boolean=false,val playerRevision:Long=0L,val castUri:String?=null,val castRequiresHeaders:Boolean=false,val activeSelectionId:Long?=null,val selectedSelectionId:Long?=null,
    /** Every engine (EXO -> VLC -> MPV) failed on this stream: another source has to be tried. */
    val allEnginesFailed:Boolean=false)

class PlaybackManager(private val context:Context){
    private val mutableState=MutableStateFlow(PlaybackState()); val state:StateFlow<PlaybackState> = mutableState
    private val scope=CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
    private var player:Player?=null;private var observer:Job?=null;private var revision=0L;private var selectionRevision=0L
    private data class LoadRequest(val uri:Uri,val title:String?,val start:Long,val subtitles:List<ExternalSubtitle>,val lang:String?,val settings:com.stremio.core.types.profile.Profile.Settings?,val castUri:String?,val castRequiresHeaders:Boolean,val selectionId:Long)
    private var request:LoadRequest?=null;private var attempted=mutableSetOf<PlayerEngine>()
    // Engines already given a second try after a server error (HTTP 5xx) on this stream.
    private var retriedServerError=mutableSetOf<PlayerEngine>();private var retryJob:Job?=null

    // Core changes selection while resolving a stream, before a local engine is ready.
    fun beginSelection():Long {val id=++selectionRevision;mutableState.value=mutableState.value.copy(selectedSelectionId=id);return id}
    fun load(uri:Uri,title:String?=null,startPositionMs:Long=0,subtitles:List<ExternalSubtitle> = emptyList(),preferredSubtitleLang:String?=null,engine:PlayerEngine=PlayerEngine.EXO,settings:com.stremio.core.types.profile.Profile.Settings?=null,castUri:String?=null,castRequiresHeaders:Boolean=false,selectionId:Long=beginSelection()){
        if(selectionId!=mutableState.value.selectedSelectionId)return
        observer?.cancel();retryJob?.cancel();player?.release();request=LoadRequest(uri,title,startPositionMs,subtitles,preferredSubtitleLang,settings,castUri,castRequiresHeaders,selectionId);attempted=mutableSetOf();retriedServerError=mutableSetOf()
        startEngine(engine,startPositionMs)
    }
    private fun startEngine(engine:PlayerEngine,position:Long){
        val r=request?:return;attempted.add(engine)
        val p=runCatching{PlayerFactory.create(context,engine,r.settings).also{it.load(r.uri,position,r.subtitles,r.lang,r.settings);it.play()}}.getOrElse{fallbackFrom(engine,position,null);return}
        player=p;publish(r.uri,r.title,true);observe(p)
    }
    private fun observe(p:Player){observer?.cancel();observer=scope.launch{p.runtimeState.collect{runtime->
        if(player!==p)return@collect;val error=runtime.error?:return@collect
        if(!isFatal(error))return@collect
        val position=runtime.positionMs.takeIf{it>0}?:request?.start?:0
        // A server error (Torrentio/TorBox preparing the link) often clears on a second request:
        // one retry on the same engine before moving on to the next one.
        if(isServerError(error)&&retriedServerError.add(p.engine)){retryJob?.cancel();retryJob=scope.launch{observer?.cancel();if(player===p){p.release();player=null};delay(1_500);if(request!=null&&player==null)startEngine(p.engine,position)};return@collect}
        // The server refused the link itself (HTTP error): VLC and MPV would get the same answer,
        // so the next source is tried at once instead of spending time on other engines.
        if(error.startsWith("HTTP ")){mutableState.value=mutableState.value.copy(allEnginesFailed=true);return@collect}
        fallbackFrom(p.engine,position,p)
    }}}
    private fun fallbackFrom(engine:PlayerEngine,position:Long,old:Player?){
        val next=when(engine){PlayerEngine.EXO->PlayerEngine.VLC;PlayerEngine.VLC->PlayerEngine.MPV;PlayerEngine.MPV->null}
        if(next==null||next in attempted){mutableState.value=mutableState.value.copy(allEnginesFailed=true);return}
        observer?.cancel();if(old!=null&&player===old){old.release();player=null}
        startEngine(next,position)
    }
    // HTTP refusals ("HTTP 500: o servidor recusou…"), network and source failures count too, so a
    // broken link moves on to VLC, MPV and then the next source instead of stopping on an error.
    private fun isFatal(message:String):Boolean{val s=message.lowercase();return s.contains("não suport")||s.contains("unsupported")||s.contains("error")||s.contains("erro")||s.contains("falhou")||s.contains("failed")||s.contains("vlc não conseguiu")||s.startsWith("http ")||s.contains("recusou")||s.contains("falha")||s.contains("não foi possível conectar")}
    private fun isServerError(message:String):Boolean=message.startsWith("HTTP 5")
    private fun publish(uri:Uri,title:String?,playing:Boolean){revision++;mutableState.value=PlaybackState(uri.toString(),title,playing,revision,request?.castUri,request?.castRequiresHeaders?:false,request?.selectionId,mutableState.value.selectedSelectionId)}
    fun attachView(view:android.view.View)=Unit;fun detachView()=Unit
    fun play(){player?.play();mutableState.value=mutableState.value.copy(isPlaying=true)};fun pause(){player?.pause();mutableState.value=mutableState.value.copy(isPlaying=false)}
    fun addExternalSubtitleTracks(tracks:List<ExternalSubtitle>){player?.addExternalSubtitleTracks(tracks)};fun addLocalSubtitle(track:ExternalSubtitle){player?.addLocalSubtitle(track)}
    fun release(){observer?.cancel();observer=null;retryJob?.cancel();player?.release();player=null;request=null;attempted.clear();revision++;mutableState.value=PlaybackState(playerRevision=revision,selectedSelectionId=mutableState.value.selectedSelectionId)}
    fun getPlayer():Player?=player
}

