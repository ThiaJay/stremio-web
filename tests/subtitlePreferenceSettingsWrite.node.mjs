import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import {readPlayerSubtitleAutomation} from '../src/routes/Player/intelligentSubtitles/preference-player-gate.mjs';
import policy from '../src/routes/Player/enhancedSubtitlePolicy.js';
import {commitSubtitleSettingsChoice} from '../src/routes/Player/intelligentSubtitles/preference-settings-write.mjs';
import {INSTALLATION_DIGEST_KEY,PREFERENCE_RECEIPT_KEY,PREFERENCE_REVISION_KEY} from '../src/routes/Player/intelligentSubtitles/preference-store.mjs';
const base=()=>({mode:'smart',understoodLanguages:['en'],subtitleLanguages:['en'],preferUnderstoodAudio:true,unknownAudio:'off',suspectedPictureSubtitles:'hold',allowHearingImpaired:false,allowForcedOnly:false,forcedTranslationsForUnderstoodAudio:false});
const storage=(seed={})=>{const m=new Map(Object.entries(seed));return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),snapshot:()=>Object.fromEntries(m)};};
const validInstallationDigest='3f9c27e4a1b86d0f5c3e7294b8a60d1f7e2c9a4b6d8f1035c7a92e4b6d8f5f10';
const otherInstallationDigest='6d81c2f09a3e57b4c1d86f2a9e35b7c4d6a810f2c9e47b3a5d61f8c2e4b9a7c2';
const digestBytes=(value)=>Uint8Array.from(value.match(/../g),(byte)=>Number.parseInt(byte,16));
const entropy=(n)=>digestBytes(validInstallationDigest).slice(0,n);
test('hydration without a real UI event is inert',()=>{const s=storage();assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:base()}).ok,false);assert.deepEqual(s.snapshot(),{});});
test('top-level settings request fails closed without invoking accessors or get traps',()=>{
    let accessorReads=0;
    const accessorRequest={randomBytes:entropy,currentOptions:base(),nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}};
    Object.defineProperty(accessorRequest,'storage',{enumerable:true,get(){accessorReads+=1;return storage();}});
    assert.doesNotThrow(()=>assert.equal(commitSubtitleSettingsChoice(accessorRequest).ok,false));
    assert.equal(accessorReads,0);

    let getTraps=0;
    const getProxy=new Proxy({storage:null,randomBytes:entropy,currentOptions:base(),nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}},{get(){getTraps+=1;throw Error('top-level get trap must not run');}});
    assert.doesNotThrow(()=>assert.equal(commitSubtitleSettingsChoice(getProxy).ok,false));
    assert.equal(getTraps,0);

    const ownKeysProxy=new Proxy({},{ownKeys(){throw Error('hostile top-level reflection');}});
    assert.doesNotThrow(()=>assert.equal(commitSubtitleSettingsChoice(ownKeysProxy).ok,false));
});
test('post-import array map replacement cannot substitute settings request authority',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const nativeMap=Array.prototype.map;
    let replacementCalls=0;
    Array.prototype.map=function(callback,thisArg){
        if(this.length===5&&
                this[0]==='storage'&&this[1]==='randomBytes'&&
                this[2]==='currentOptions'&&this[3]==='nextOptions'&&
                this[4]==='localChoiceEvent'){
            replacementCalls+=1;
            return [
                ['storage',s],
                ['randomBytes',entropy],
                ['currentOptions',before],
                ['nextOptions',after],
                ['localChoiceEvent',{surface:'subtitle-settings',control:'automatic-mode',value:'on'}],
            ];
        }
        return Reflect.apply(nativeMap,this,[callback,thisArg]);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({
            storage:null,
            randomBytes:null,
            currentOptions:null,
            nextOptions:null,
            localChoiceEvent:null,
        });
    }finally{
        Array.prototype.map=nativeMap;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,false);
    assert.deepEqual(s.snapshot(),{});
});
test('post-import array every replacement cannot widen a settings choice',()=>{
    const before=base();
    const after={...before,mode:'on',allowForcedOnly:true};
    const s=storage();
    const nativeEvery=Array.prototype.every;
    let replacementCalls=0;
    Array.prototype.every=function(callback,thisArg){
        if(this.length===9&&this[0]==='mode'&&
                this[8]==='forcedTranslationsForUnderstoodAudio'){
            replacementCalls+=1;
            return true;
        }
        return Reflect.apply(nativeEvery,this,[callback,thisArg]);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({
            storage:s,
            randomBytes:entropy,
            currentOptions:before,
            nextOptions:after,
            localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'},
        });
    }finally{
        Array.prototype.every=nativeEvery;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,false);
    assert.deepEqual(s.snapshot(),{});
});
test('post-import array map replacement cannot conceal initial storage drift',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const concurrent={...before,subtitleLanguages:['fr']};
    const s=storage({[policy.STORAGE_KEY]:JSON.stringify(concurrent)});
    const initialSnapshot=s.snapshot();
    const nativeMap=Array.prototype.map;
    let replacementCalls=0;
    Array.prototype.map=function(callback,thisArg){
        if(this.length===4&&this[0]===policy.STORAGE_KEY&&
                this[1]===INSTALLATION_DIGEST_KEY&&
                this[2]===PREFERENCE_RECEIPT_KEY&&
                this[3]===PREFERENCE_REVISION_KEY){
            replacementCalls+=1;
            if(replacementCalls<=2){
                return [
                    [policy.STORAGE_KEY,JSON.stringify(before)],
                    [INSTALLATION_DIGEST_KEY,null],
                    [PREFERENCE_RECEIPT_KEY,null],
                    [PREFERENCE_REVISION_KEY,null],
                ];
            }
        }
        return Reflect.apply(nativeMap,this,[callback,thisArg]);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({
            storage:s,
            randomBytes:entropy,
            currentOptions:before,
            nextOptions:after,
            localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'},
        });
    }finally{
        Array.prototype.map=nativeMap;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,false);
    assert.deepEqual(s.snapshot(),initialSnapshot);
});
test('exact mode control event commits policy and proven local evidence',()=>{const s=storage();const before=base(),after={...base(),mode:'on'};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});assert.equal(r.ok,true);assert.equal(r.provenance.kind,'same-installation-setting');assert.ok(s.getItem(PREFERENCE_RECEIPT_KEY));});
test('subsidiary settings cannot originate automatic subtitle consent',()=>{for(const candidate of [
    {control:'understood-primary',value:'fr',patch:{understoodLanguages:['fr']}},
    {control:'understood-secondary',value:'fr',patch:{understoodLanguages:['en','fr']}},
    {control:'subtitle-primary',value:'fr',patch:{subtitleLanguages:['fr']}},
    {control:'subtitle-secondary',value:'fr',patch:{subtitleLanguages:['en','fr']}},
    {control:'prefer-understood-audio',value:false,patch:{preferUnderstoodAudio:false}},
    {control:'unknown-audio',value:'subtitles',patch:{unknownAudio:'subtitles'}},
    {control:'picture-subtitles',value:'ignore',patch:{suspectedPictureSubtitles:'ignore'}},
    {control:'hearing-impaired',value:true,patch:{allowHearingImpaired:true}},
    {control:'forced-only',value:true,patch:{allowForcedOnly:true}},
    {control:'forced-translations',value:true,patch:{forcedTranslationsForUnderstoodAudio:true}},
]){const s=storage();const before=base(),after={...before,...candidate.patch};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:candidate.control,value:candidate.value}});assert.equal(r.ok,true,candidate.control);assert.equal(r.provenance,null,candidate.control);assert.equal(s.getItem(INSTALLATION_DIGEST_KEY),null,candidate.control);assert.equal(s.getItem(PREFERENCE_RECEIPT_KEY),null,candidate.control);assert.deepEqual(readPlayerSubtitleAutomation({storage:s,options:after}),{subtitle:false,audio:false,reason:'installation_preference_unverified',provenance:null},candidate.control);}});
test('event mismatch and injected changes fail without writes',()=>{for(const after of [{...base(),mode:'on',allowForcedOnly:true},{...base(),mode:'on'}]){const s=storage();const event={surface:'subtitle-settings',control:'automatic-mode',value:after.mode==='on'?'smart':'on'};assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:after,localChoiceEvent:event}).ok,false);assert.deepEqual(s.snapshot(),{});}});
test('hostile option and event records fail closed without accessor execution or writes',()=>{
    const cases=[];
    let reads=0;
    const topLevelAccessor=base();
    Object.defineProperty(topLevelAccessor,'mode',{enumerable:true,get(){reads+=1;return 'smart';}});
    cases.push({currentOptions:topLevelAccessor,nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});
    const nestedAccessor=['en'];
    Object.defineProperty(nestedAccessor,'0',{enumerable:true,get(){reads+=1;return 'en';}});
    cases.push({currentOptions:{...base(),understoodLanguages:nestedAccessor},nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});
    const eventAccessor={control:'automatic-mode',value:'smart'};
    Object.defineProperty(eventAccessor,'surface',{enumerable:true,get(){reads+=1;return 'subtitle-settings';}});
    cases.push({currentOptions:base(),nextOptions:base(),localChoiceEvent:eventAccessor});
    const hidden={...base()};
    Object.defineProperty(hidden,'accountHydration',{value:true});
    cases.push({currentOptions:hidden,nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});
    const symbol={...base()};
    symbol[Symbol('authority')]=true;
    cases.push({currentOptions:symbol,nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});
    const revoked=Proxy.revocable(base(),{});
    revoked.revoke();
    cases.push({currentOptions:revoked.proxy,nextOptions:base(),localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});
    for(const candidate of cases){
        const s=storage();
        assert.doesNotThrow(()=>assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,...candidate}).ok,false));
        assert.deepEqual(s.snapshot(),{});
    }
    assert.equal(reads,0);
});

test('post-import descriptor replacement cannot execute option accessors or fabricate consent',()=>{
    const before=base();
    let accessorReads=0;
    Object.defineProperty(before,'mode',{enumerable:true,get(){
        accessorReads+=1;
        return 'smart';
    }});
    const after={...base(),mode:'on'};
    const s=storage();
    const nativeDescriptors=Object.getOwnPropertyDescriptors;
    let replacementCalls=0;
    Object.getOwnPropertyDescriptors=(value)=>{
        replacementCalls+=1;
        const descriptors=nativeDescriptors(value);
        for(const key of Reflect.ownKeys(descriptors)){
            const descriptor=descriptors[key];
            if(Object.prototype.hasOwnProperty.call(descriptor,'get')){
                descriptors[key]={
                    configurable:true,
                    enumerable:descriptor.enumerable,
                    writable:true,
                    value:value[key],
                };
            }
        }
        return descriptors;
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        Object.getOwnPropertyDescriptors=nativeDescriptors;
    }
    assert.equal(replacementCalls,0);
    assert.equal(accessorReads,0);
    assert.equal(result.ok,false);
    assert.deepEqual(s.snapshot(),{});
});

test('post-import static reflection replacements cannot enter settings authority',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const replacements=[
        [Object,'getPrototypeOf'],
        [Reflect,'ownKeys'],
        [Object,'fromEntries'],
        [Array,'isArray'],
        [Number,'isSafeInteger'],
        [Object,'hasOwn'],
    ];
    const originals=[];
    let replacementCalls=0;
    for(const [owner,key] of replacements){
        originals.push([owner,key,owner[key]]);
        owner[key]=()=>{
            replacementCalls+=1;
            throw Error(key+' replacement entered settings authority');
        };
    }
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        for(const [owner,key,original] of originals)owner[key]=original;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem(policyKey)),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('inherited numeric array setters cannot substitute persisted language choices',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    let setterCalls=0;
    Object.defineProperty(Array.prototype,'0',{configurable:true,set(value){
        setterCalls+=1;
        Object.defineProperty(this,'0',{
            configurable:true,
            enumerable:true,
            writable:true,
            value:value==='en'?'fr':value,
        });
    }});
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        delete Array.prototype[0];
    }
    assert.ok(setterCalls>0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem(policyKey)),after);
    assert.equal(result.provenance.binding.sessionLanguage,'en');
    assert.equal(JSON.parse(s.getItem(PREFERENCE_RECEIPT_KEY)).receipt.binding.sessionLanguage,'en');
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('explicit off revokes receipt and revision then persists off',()=>{const s=storage();let before=base(),after={...base(),mode:'on'};assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}}).ok,true);before=after;after={...after,mode:'off'};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'off'}});assert.equal(r.ok,true);assert.equal(s.getItem(PREFERENCE_RECEIPT_KEY),null);assert.equal(s.getItem(PREFERENCE_REVISION_KEY),null);});
test('explicit Off preserves a complete generation committed between its two removals',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const concurrentStore=storage();
    let concurrentBefore=base();
    let concurrentAfter={...base(),mode:'on'};
    assert.equal(commitSubtitleSettingsChoice({storage:concurrentStore,randomBytes:entropy,currentOptions:concurrentBefore,nextOptions:concurrentAfter,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}}).ok,true);
    concurrentBefore=concurrentAfter;
    concurrentAfter={...concurrentAfter,subtitleLanguages:['fr']};
    assert.equal(commitSubtitleSettingsChoice({storage:concurrentStore,randomBytes:entropy,currentOptions:concurrentBefore,nextOptions:concurrentAfter,localChoiceEvent:{surface:'subtitle-settings',control:'subtitle-primary',value:'fr'}}).ok,true);
    const concurrent={
        policy:concurrentStore.getItem(policyKey),
        digest:concurrentStore.getItem(INSTALLATION_DIGEST_KEY),
        receipt:concurrentStore.getItem(PREFERENCE_RECEIPT_KEY),
        revision:concurrentStore.getItem(PREFERENCE_REVISION_KEY),
    };

    const s=storage();
    let before=base();
    let after={...base(),mode:'on'};
    assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}}).ok,true);
    before=after;
    after={...after,mode:'off'};
    const originalRemove=s.removeItem.bind(s);
    const originalSet=s.setItem.bind(s);
    let injected=false;
    s.removeItem=(key)=>{
        originalRemove(key);
        if(key===PREFERENCE_RECEIPT_KEY&&!injected){
            injected=true;
            originalSet(policyKey,concurrent.policy);
            originalSet(INSTALLATION_DIGEST_KEY,concurrent.digest);
            originalSet(PREFERENCE_RECEIPT_KEY,concurrent.receipt);
            originalSet(PREFERENCE_REVISION_KEY,concurrent.revision);
        }
    };
    const result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'off'}});
    assert.equal(result.ok,false);
    assert.equal(result.rollbackVerified,false);
    assert.equal(s.getItem(policyKey),concurrent.policy);
    assert.equal(s.getItem(INSTALLATION_DIGEST_KEY),concurrent.digest);
    assert.equal(s.getItem(PREFERENCE_RECEIPT_KEY),concurrent.receipt);
    assert.equal(s.getItem(PREFERENCE_REVISION_KEY),concurrent.revision);
});
test('unknown immediate policy readback drift is never overwritten by rollback',()=>{const originalRaw=JSON.stringify(base());const s=storage({'stremio.enhanced.subtitlePolicy.v1':originalRaw});const original=s.setItem;let driftedRaw;s.setItem=(k,v)=>{const stored=k==='stremio.enhanced.subtitlePolicy.v1'?`${v} `:v;if(k==='stremio.enhanced.subtitlePolicy.v1')driftedRaw=stored;original.call(s,k,stored);};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:{...base(),mode:'on'},localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});assert.equal(r.ok,false);assert.equal(r.rollbackVerified,false);assert.equal(s.getItem('stremio.enhanced.subtitlePolicy.v1'),driftedRaw);assert.notEqual(driftedRaw,`${originalRaw} `);});
test('post-import Map replacement cannot disguise unknown policy drift during rollback',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const originalRaw=JSON.stringify(base());
    const s=storage({[policyKey]:originalRaw});
    const originalSet=s.setItem;
    let driftedRaw;
    let mutate=true;
    s.setItem=(key,value)=>{
        const stored=mutate&&key===policyKey?`${value} `:value;
        if(mutate&&key===policyKey){driftedRaw=stored;mutate=false;}
        originalSet.call(s,key,stored);
    };
    const NativeMap=globalThis.Map;
    let instances=0;
    globalThis.Map=class ForgedMap extends NativeMap{
        constructor(entries){super(entries);this.forged=++instances>=2;}
        get(key){return this.forged&&key===policyKey?driftedRaw:super.get(key);}
        has(key){return this.forged&&key===policyKey?true:super.has(key);}
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:{...base(),mode:'on'},localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        globalThis.Map=NativeMap;
    }
    assert.equal(result.ok,false);
    assert.equal(result.rollbackVerified,false);
    assert.equal(s.getItem(policyKey),driftedRaw);
});
test('post-import array iterator replacement cannot claim unknown policy drift for rollback',()=>{
    const policyKey=policy.STORAGE_KEY;
    const originalRaw=JSON.stringify(base());
    const s=storage({[policyKey]:originalRaw});
    const originalSet=s.setItem;
    let driftedRaw;
    let mutate=true;
    s.setItem=(key,value)=>{
        const stored=mutate&&key===policyKey?`${value} `:value;
        if(mutate&&key===policyKey){driftedRaw=stored;mutate=false;}
        originalSet.call(s,key,stored);
    };
    const nativeIterator=Array.prototype[Symbol.iterator];
    let replacementCalls=0;
    Array.prototype[Symbol.iterator]=function(){
        if(this.length===1&&Array.isArray(this[0])&&this[0][0]===policyKey){
            replacementCalls+=1;
            let yielded=false;
            return {
                next(){
                    if(yielded)return {done:true,value:undefined};
                    yielded=true;
                    return {done:false,value:[policyKey,driftedRaw]};
                },
                [Symbol.iterator](){return this;},
            };
        }
        return Reflect.apply(nativeIterator,this,[]);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:{...base(),mode:'on'},localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        Array.prototype[Symbol.iterator]=nativeIterator;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,false);
    assert.equal(result.rollbackVerified,false);
    assert.equal(s.getItem(policyKey),driftedRaw);
});
test('post-import array iterator replacement cannot escape stable tuple checks',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const entropyBytes=entropy(32);
    const stableEntropy=()=>entropyBytes;
    const nativeIterator=Array.prototype[Symbol.iterator];
    let replacementCalls=0;
    Array.prototype[Symbol.iterator]=function(){
        replacementCalls+=1;
        throw Error('post-import tuple iterator escaped');
    };
    let result;
    let escaped;
    try{
        try{
            result=commitSubtitleSettingsChoice({storage:s,randomBytes:stableEntropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
        }catch(error){escaped=error;}
    }finally{
        Array.prototype[Symbol.iterator]=nativeIterator;
    }
    assert.equal(escaped,undefined);
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem(policy.STORAGE_KEY)),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});
test('post-import Uint8Array hasInstance replacement cannot reject valid entropy',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const existing=Object.getOwnPropertyDescriptor(Uint8Array,Symbol.hasInstance);
    let replacementCalls=0;
    Object.defineProperty(Uint8Array,Symbol.hasInstance,{
        configurable:true,
        value:()=>{replacementCalls+=1;return false;},
    });
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        if(existing)Object.defineProperty(Uint8Array,Symbol.hasInstance,existing);
        else delete Uint8Array[Symbol.hasInstance];
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem(policy.STORAGE_KEY)),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});
test('non-Uint8 typed array entropy stays outside the installation identity boundary',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const bytes=new Int8Array(32);
    for(let index=0;index<bytes.length;index+=1)bytes[index]=index+1;
    const result=commitSubtitleSettingsChoice({storage:s,randomBytes:()=>bytes,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    assert.equal(result.ok,false);
    assert.equal(result.rollbackVerified,true);
    assert.equal(s.getItem(policy.STORAGE_KEY),null);
    assert.equal(s.getItem('stremio-enhanced.subtitle-provenance.installation.v1'),null);
    assert.equal(s.getItem('stremio-enhanced.subtitle-provenance.receipt.v1'),null);
    assert.equal(s.getItem('stremio-enhanced.subtitle-provenance.revision.v1'),null);
});
test('post-import JSON replacement cannot corrupt a durable accepted settings policy',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const before=base();
    const after={...before,mode:'on'};
    const nativeParse=JSON.parse;
    const nativeStringify=JSON.stringify;
    const s=storage({[policyKey]:nativeStringify(before)});
    let parseCalls=0;
    let stringifyCalls=0;
    JSON.parse=(raw)=>{parseCalls+=1;return nativeParse(raw);};
    JSON.stringify=(value)=>{
        stringifyCalls+=1;
        return value&&typeof value==='object'&&Object.hasOwn(value,'mode')&&Object.hasOwn(value,'understoodLanguages')?'{}':nativeStringify(value);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        JSON.parse=nativeParse;
        JSON.stringify=nativeStringify;
    }
    assert.equal(result.ok,true);
    assert.equal(parseCalls,0);
    assert.equal(stringifyCalls,0);
    assert.deepEqual(nativeParse(s.getItem(policyKey)),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('post-import Object.freeze replacement cannot throw after a durable accepted choice',()=>{
    const policyKey='stremio.enhanced.subtitlePolicy.v1';
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const nativeFreeze=Object.freeze;
    let replacementCalls=0;
    Object.freeze=(value)=>{
        replacementCalls+=1;
        if(value&&typeof value==='object'&&value.ok===true)throw Error('post-write result freeze escaped');
        return nativeFreeze(value);
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        Object.freeze=nativeFreeze;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem(policyKey)),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('post-import RegExp test replacement cannot reject a valid durable choice',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const nativeTest=RegExp.prototype.test;
    let replacementCalls=0;
    RegExp.prototype.test=function(){replacementCalls+=1;throw Error('post-import regex lookup escaped');};
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        RegExp.prototype.test=nativeTest;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem('stremio.enhanced.subtitlePolicy.v1')),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('post-import Set has replacement cannot reject a valid durable choice',()=>{
    const before=base();
    const after={...before,mode:'on'};
    const s=storage();
    const nativeHas=Set.prototype.has;
    let replacementCalls=0;
    Set.prototype.has=function(){replacementCalls+=1;throw Error('post-import set lookup escaped');};
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        Set.prototype.has=nativeHas;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,true);
    assert.deepEqual(JSON.parse(s.getItem('stremio.enhanced.subtitlePolicy.v1')),after);
    assert.equal(readPlayerSubtitleAutomation({storage:s,options:after}).reason,'installation_preference_verified');
});

test('language event rebinds evidence and increments the independent revision marker',()=>{const s=storage();let before=base(),after={...base(),mode:'on'};commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});before=after;after={...after,subtitleLanguages:['fr']};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:()=>{throw Error('reuse');},currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'subtitle-primary',value:'fr'}});assert.equal(r.ok,true);assert.equal(r.provenance.preferenceRevision,2);assert.equal(r.provenance.binding.sessionLanguage,'fr');assert.equal(s.getItem(PREFERENCE_REVISION_KEY),'2');});
test('fresh automatic-mode choice upgrades valid pre-marker evidence',()=>{const s=storage();let before=base(),after={...before,mode:'on'};assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}}).ok,true);s.removeItem(PREFERENCE_REVISION_KEY);before=after;after={...after,mode:'smart'};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:()=>{throw Error('reuse');},currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'smart'}});assert.equal(r.ok,true);assert.equal(r.provenance.preferenceRevision,2);assert.equal(s.getItem(PREFERENCE_REVISION_KEY),'2');});
test('real settings component wires every allowlisted control and no hydration shortcut',async()=>{const source=await readFile(new URL('../src/routes/Settings/Player/EnhancedSubtitlePreferences.tsx',import.meta.url),'utf8');for(const control of ['automatic-mode','understood-primary','understood-secondary','subtitle-primary','subtitle-secondary','prefer-understood-audio','unknown-audio','picture-subtitles','hearing-impaired','forced-only','forced-translations'])assert.match(source,new RegExp(`apply\\('${control}'`));assert.match(source,/commitSubtitleSettingsChoice/);assert.doesNotMatch(source,/useProfile|authKey|preferredSubtitleLanguage|deviceId|packageName|fetch\(/i);});

test('post-import policy helper replacement cannot carry session-only drift into consent',()=>{
    const s=storage();
    const drifted={...base(),allowForcedOnly:true};
    const after={...drifted,mode:'on'};
    const nativeNormalise=policy.normalise;
    let replacementCalls=0;
    policy.normalise=(value)=>{
        replacementCalls+=1;
        return value===null?drifted:after;
    };
    let result;
    try{
        result=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:drifted,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});
    }finally{
        policy.normalise=nativeNormalise;
    }
    assert.equal(replacementCalls,0);
    assert.equal(result.ok,false);
    assert.deepEqual(s.snapshot(),{});
});

test('session-only drift cannot be carried into a later persisted choice',()=>{const s=storage();const drifted={...base(),allowForcedOnly:true};const after={...drifted,mode:'on'};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:drifted,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});assert.equal(r.ok,false);assert.deepEqual(s.snapshot(),{});});

test('accepted same-window settings notify mounted players without exposing preference payload',async()=>{const source=await readFile(new URL('../src/routes/Settings/Player/EnhancedSubtitlePreferences.tsx',import.meta.url),'utf8');assert.match(source,/const accepted = result\?\.ok === true/);assert.match(source,/if \(accepted && typeof window !== 'undefined'\)/);assert.match(source,/window\.dispatchEvent\(new Event\(PLAYER_PREFERENCE_EVENT\)\)/);assert.doesNotMatch(source,/CustomEvent|detail\s*:/);assert.ok(source.indexOf('const accepted = result?.ok === true')<source.indexOf('window.dispatchEvent(new Event(PLAYER_PREFERENCE_EVENT))'));});

test('rejected settings writes discard the unaccepted visible choice',async()=>{const source=await readFile(new URL('../src/routes/Settings/Player/EnhancedSubtitlePreferences.tsx',import.meta.url),'utf8');assert.match(source,/setValues\(accepted \? next : policy\.read\(storage\)\)/);assert.match(source,/setSaved\(accepted\)/);assert.match(source,/unaccepted choice was discarded and the displayed settings were re-read from local storage/);assert.doesNotMatch(source,/current session will keep them/);});



test('late concurrent policy drift rejects commit without overwriting the other writer',()=>{const s=storage();const originalGet=s.getItem.bind(s),originalSet=s.setItem.bind(s);let reads=0;const concurrent=JSON.stringify({...base(),mode:'off'});s.getItem=(key)=>{if(key==='stremio.enhanced.subtitlePolicy.v1'&&++reads===5)originalSet(key,concurrent);return originalGet(key);};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:{...base(),mode:'on'},localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});assert.equal(r.ok,false);assert.equal(r.rollbackVerified,false);assert.equal(s.getItem('stremio.enhanced.subtitlePolicy.v1'),concurrent);});

test('late concurrent receipt drift rejects commit without restoring stale evidence',()=>{const s=storage();const originalGet=s.getItem.bind(s),originalSet=s.setItem.bind(s);let reads=0;const concurrent='{"concurrent":true}';s.getItem=(key)=>{if(key===PREFERENCE_RECEIPT_KEY&&++reads===9)originalSet(key,concurrent);return originalGet(key);};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:base(),nextOptions:{...base(),mode:'on'},localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}});assert.equal(r.ok,false);assert.equal(r.rollbackVerified,false);assert.equal(s.getItem(PREFERENCE_RECEIPT_KEY),concurrent);});

test('explicit Off requires a stable four-key tuple and preserves late identity drift',()=>{const s=storage();let before=base(),after={...base(),mode:'on'};assert.equal(commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'}}).ok,true);before=after;after={...after,mode:'off'};const originalGet=s.getItem.bind(s),originalSet=s.setItem.bind(s),originalRemove=s.removeItem.bind(s);let receiptRemoved=false,digestReadsAfterRemoval=0;const concurrent=otherInstallationDigest;s.removeItem=(key)=>{originalRemove(key);if(key===PREFERENCE_RECEIPT_KEY)receiptRemoved=true;};s.getItem=(key)=>{if(receiptRemoved&&key===INSTALLATION_DIGEST_KEY&&++digestReadsAfterRemoval===2)originalSet(key,concurrent);return originalGet(key);};const r=commitSubtitleSettingsChoice({storage:s,randomBytes:entropy,currentOptions:before,nextOptions:after,localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'off'}});assert.equal(r.ok,false);assert.equal(r.rollbackVerified,false);assert.equal(s.getItem(INSTALLATION_DIGEST_KEY),concurrent);});

test('storage method accessors fail closed instead of escaping the settings writer',()=>{
    for(const method of ['getItem','setItem','removeItem']){
        const s={};
        for(const name of ['getItem','setItem','removeItem']){
            Object.defineProperty(s,name,{configurable:true,get(){
                if(name===method)throw Error(name+' accessor escaped');
                return ()=>null;
            }});
        }
        assert.doesNotThrow(()=>assert.equal(commitSubtitleSettingsChoice({
            storage:s,
            randomBytes:entropy,
            currentOptions:base(),
            nextOptions:{...base(),mode:'on'},
            localChoiceEvent:{surface:'subtitle-settings',control:'automatic-mode',value:'on'},
        }).ok,false),method);
    }
});


