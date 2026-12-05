import { RADIUS } from "../../theme/radius";
import React, { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Screen, fonts, space, usePalette } from "../../components/ui";
import { SairaText } from "../../components/ui/SairaText";
import { GiftHistoryItem, GiftRecord, giftsApi } from "../../lib/api/gifts.api";
import { BASE_URL } from "../../lib/api/client";

const ORIGIN = BASE_URL.replace(/\/api\/v1\/?$/, "");
const imageUrl = (value?: string) => !value ? undefined : /^https?:\/\//i.test(value) ? value : `${ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;

export default function GiftCollectionScreen() {
  const { userId: rawId } = useLocalSearchParams<{userId:string}>();
  const userId = Array.isArray(rawId) ? rawId[0] : rawId;
  const router = useRouter();
  const p = usePalette();
  const s = useMemo(() => StyleSheet.create({
    header:{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:space.screen,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:p.line},
    back:{width:38,height:38,borderRadius:RADIUS.global,backgroundColor:p.surface,alignItems:"center",justifyContent:"center"},
    title:{fontFamily:fonts.bold,fontSize:19,color:p.text}, subtitle:{fontSize:12,color:p.muted,marginTop:3},
    content:{padding:space.screen}, count:{fontFamily:fonts.semiBold,fontSize:14,color:p.text,marginBottom:12},
    grid:{flexDirection:"row",flexWrap:"wrap",gap:10}, card:{width:"31%",alignItems:"center",padding:10,borderWidth:1,borderColor:p.line,borderRadius:RADIUS.global,backgroundColor:p.card},
    image:{width:68,height:68}, emoji:{fontSize:40,height:68,textAlignVertical:"center"}, name:{fontFamily:fonts.semiBold,fontSize:12,color:p.text,textAlign:"center"},
    message:{fontSize:11,color:p.muted,textAlign:"center",marginTop:4}, empty:{alignItems:"center",paddingVertical:48,gap:8}, emptyTitle:{fontFamily:fonts.semiBold,color:p.text,fontSize:15}, emptyText:{fontSize:12,color:p.muted,textAlign:"center"},
  }),[p]);
  const [collection,setCollection] = useState<{totalReceived:number;pinnedGifts:GiftHistoryItem[];recentGifts:GiftHistoryItem[]}|null>(null);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  useEffect(()=>{let alive=true; if(!userId)return; giftsApi.collection(userId).then((data)=>{if(alive)setCollection(data)}).catch((err:any)=>{if(alive)setError(err?.response?.data?.message||"This gift collection is unavailable.")}).finally(()=>{if(alive)setLoading(false)});return()=>{alive=false}},[userId]);
  const collectionError = error || (!userId ? "No user was selected." : "");
  const entries = collection?.pinnedGifts?.length ? collection.pinnedGifts : collection?.recentGifts || [];
  return <Screen>
    <View style={s.header}><Pressable style={s.back} onPress={()=>router.back()} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="arrow-back" size={20} color={p.text}/></Pressable><View><SairaText style={s.title}>Gift collection</SairaText><SairaText style={s.subtitle}>Public gifts received</SairaText></View></View>
    <ScrollView contentContainerStyle={s.content}>
      {loading&&userId?<ActivityIndicator color={p.primary} style={{marginTop:35}}/>:collectionError?<View style={s.empty}><Ionicons name="lock-closed-outline" size={28} color={p.muted}/><SairaText style={s.emptyTitle}>Collection unavailable</SairaText><SairaText style={s.emptyText}>{collectionError}</SairaText></View>:<>
        <SairaText style={s.count}>{collection?.totalReceived||0} gifts received</SairaText>
        {entries.length?<View style={s.grid}>{entries.map((entry,index)=>{const gift=(entry.gift||{}) as GiftRecord;return <View key={entry.id||`${gift.slug}-${index}`} style={s.card}>{gift.image?<Image source={{uri:imageUrl(gift.image)}} style={s.image} contentFit="contain"/>:<SairaText style={s.emoji}>{gift.icon||"🎁"}</SairaText>}<SairaText style={s.name} numberOfLines={2}>{gift.name||"Gift"}</SairaText>{entry.personalMessage?<SairaText style={s.message} numberOfLines={2}>{entry.personalMessage}</SairaText>:null}</View>})}</View>:<View style={s.empty}><Ionicons name="gift-outline" size={30} color={p.muted}/><SairaText style={s.emptyTitle}>No public gifts yet</SairaText><SairaText style={s.emptyText}>Gifts shared publicly will appear here.</SairaText></View>}
      </>}
    </ScrollView>
  </Screen>;
}
