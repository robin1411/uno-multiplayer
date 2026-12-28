import pathlib
def rep(p, old, new):
    f = pathlib.Path(p); s = f.read_text(); assert old in s, (p, old[:60]); f.write_text(s.replace(old, new, 1))
with open('android/app/build.gradle', 'a') as f:
    f.write("\ndependencies { implementation 'com.google.firebase:firebase-messaging:24.1.0' }\n")
rep('android/app/src/main/AndroidManifest.xml', '<uses-permission android:name="android.permission.RECORD_AUDIO" />', '<uses-permission android:name="android.permission.RECORD_AUDIO" /><uses-permission android:name="android.permission.POST_NOTIFICATIONS" />')
rep('android/app/src/main/AndroidManifest.xml', '</application>', '<service android:name=".UnoMessagingService" android:exported="false"><intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT"/></intent-filter></service><meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="uno_notifications"/></application>')
main = 'android/app/src/main/java/com/robin1411/unomultiplayer/MainActivity.java'
rep(main, 'import android.webkit.*;', 'import android.webkit.*;\nimport android.app.*;\nimport android.content.*;\nimport android.content.pm.PackageManager;\nimport android.os.Build;\nimport com.google.firebase.FirebaseApp;\nimport com.google.firebase.FirebaseOptions;\nimport com.google.firebase.messaging.FirebaseMessaging;')
rep(main, 'super.onCreate(b);', 'super.onCreate(b); initFcm();')
methods = '''void initFcm(){ try{ if(Build.VERSION.SDK_INT>=26){ NotificationManager nm=(NotificationManager)getSystemService(NOTIFICATION_SERVICE); nm.createNotificationChannel(new NotificationChannel("uno_notifications","UNO notifications",NotificationManager.IMPORTANCE_HIGH)); } if(Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},7); if(FirebaseApp.getApps(this).isEmpty()){ FirebaseOptions o=new FirebaseOptions.Builder().setApiKey("AIzaSyBr_ds136L6D0Fid3gSMz3eJaFei1deQS4").setApplicationId("1:508990332468:android:7a67b6376738bad71a7461").setProjectId("uno-multiplayer-c3c1e").setGcmSenderId("508990332468").build(); FirebaseApp.initializeApp(this,o); } FirebaseMessaging.getInstance().getToken().addOnSuccessListener(t->{ getSharedPreferences("uno",MODE_PRIVATE).edit().putString("fcmToken",t).apply(); injectFcmToken(); }); new android.os.Handler(getMainLooper()).postDelayed(this::injectFcmToken,3000); new android.os.Handler(getMainLooper()).postDelayed(this::injectFcmToken,10000); }catch(Exception e){} } void injectFcmToken(){ try{ String t=getSharedPreferences("uno",MODE_PRIVATE).getString("fcmToken",null); if(t!=null && web!=null) web.evaluateJavascript("(function(t){try{localStorage.setItem('unoFcmToken',t);window.__UNO_FCM_TOKEN=t;}catch(e){}})('"+t+"')",null); }catch(Exception e){} }\n'''
rep(main, '@Override public void onRequestPermissionsResult', methods + '@Override public void onRequestPermissionsResult')
pathlib.Path('android/app/src/main/java/com/robin1411/unomultiplayer/UnoMessagingService.java').write_text('''package com.robin1411.unomultiplayer;
import android.app.*;
import android.content.*;
import android.os.Build;
import com.google.firebase.messaging.*;
public class UnoMessagingService extends FirebaseMessagingService {
  public void onNewToken(String t){ getSharedPreferences("uno",MODE_PRIVATE).edit().putString("fcmToken",t).apply(); }
  public void onMessageReceived(RemoteMessage m){
    String title="UNO Multiplayer", body="You have a new notification";
    if(m.getNotification()!=null){ if(m.getNotification().getTitle()!=null) title=m.getNotification().getTitle(); if(m.getNotification().getBody()!=null) body=m.getNotification().getBody(); }
    NotificationManager nm=(NotificationManager)getSystemService(NOTIFICATION_SERVICE);
    if(Build.VERSION.SDK_INT>=26) nm.createNotificationChannel(new NotificationChannel("uno_notifications","UNO notifications",NotificationManager.IMPORTANCE_HIGH));
    Intent i=new Intent(this,MainActivity.class); i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TOP);
    PendingIntent pi=PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b = Build.VERSION.SDK_INT>=26 ? new Notification.Builder(this,"uno_notifications") : new Notification.Builder(this);
    Notification n=b.setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(title).setContentText(body).setAutoCancel(true).setContentIntent(pi).build();
    nm.notify((int)System.currentTimeMillis(),n);
  }
}
''')
print('FCM Android patch applied')
pathlib.Path('android/gradle.properties').write_text('android.useAndroidX=true\n')
