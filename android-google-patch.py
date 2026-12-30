import pathlib, re

WEB = "508990332468-qbv7pt4oid90a2ijo6fdecqb110gh9on.apps.googleusercontent.com"
p = pathlib.Path("android/app/src/main/java/com/robin1411/unomultiplayer/MainActivity.java")
s = p.read_text()

imports = """
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.concurrent.Executors;
"""
s = re.sub(r"@JavascriptInterface public void googleSignIn\(\) \{ runOnUiThread.*?@JavascriptInterface public void gmailSignIn", "@JavascriptInterface public void gmailSignIn", s, count=1, flags=re.S)
s, n = re.subn(r"^(package [^;]+;)", r"\1" + imports, s, count=1, flags=re.M)
assert n, "package anchor missing"

methods = r'''
  static final String WEB_CLIENT_ID = "__WEB__";
  void deliverGoogleToken(String tok){ runOnUiThread(()->js("window.__unoGoogleIdToken&&window.__unoGoogleIdToken("+org.json.JSONObject.quote(tok)+");")); }
  void legacyGoogleSignIn(){ runOnUiThread(()->{ GoogleSignInOptions o=new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN).requestIdToken(WEB_CLIENT_ID).requestEmail().build(); com.google.android.gms.auth.api.signin.GoogleSignInClient c=GoogleSignIn.getClient(this,o); c.signOut().addOnCompleteListener(t->startActivityForResult(c.getSignInIntent(),2002)); }); }
  void startCredentialSignIn(){ runOnUiThread(()->{ try{
    GetGoogleIdOption opt=new GetGoogleIdOption.Builder().setFilterByAuthorizedAccounts(false).setServerClientId(WEB_CLIENT_ID).setAutoSelectEnabled(false).build();
    GetCredentialRequest req=new GetCredentialRequest.Builder().addCredentialOption(opt).build();
    CredentialManager.create(this).getCredentialAsync(this,req,null,Executors.newSingleThreadExecutor(),new CredentialManagerCallback<GetCredentialResponse,GetCredentialException>(){
      public void onResult(GetCredentialResponse r){ try{ Credential c=r.getCredential(); if(c instanceof CustomCredential && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(c.getType())){ deliverGoogleToken(GoogleIdTokenCredential.createFrom(c.getData()).getIdToken()); } else legacyGoogleSignIn(); }catch(Exception e){ legacyGoogleSignIn(); } }
      public void onError(GetCredentialException e){ if(e instanceof GetCredentialCancellationException){ runOnUiThread(()->js("window.__unoGoogleIdToken&&window.__unoGoogleIdToken(null);")); } else legacyGoogleSignIn(); }
    });
  }catch(Exception e){ legacyGoogleSignIn(); } }); }
'''.replace("__WEB__", WEB)
assert "public class Bridge" in s, "Bridge anchor missing"
s = s.replace("public class Bridge", methods + "\n  public class Bridge", 1)

bridge = "@JavascriptInterface public void signInWithGoogle(){ startCredentialSignIn(); } @JavascriptInterface public void signInWithGoogle(String cid){ startCredentialSignIn(); } @JavascriptInterface public void googleSignIn(){ startCredentialSignIn(); } @JavascriptInterface public void googleSignIn(String cid){ startCredentialSignIn(); }"
s, n = re.subn(r"@JavascriptInterface public void googleSignIn\(String cid\)\{.*?\}\); \}", bridge, s, count=1, flags=re.S)
assert n, "googleSignIn anchor missing"

old = 'js("window.onNativeGoogleSignIn'
assert old in s, "legacy callback anchor missing"
s = s.replace(old, 'js("window.__unoGoogleIdToken&&window.__unoGoogleIdToken(("+payload+").idToken);window.onNativeGoogleSignIn', 1)

footer_js = "(function(){if(window.__unoFooter)return;window.__unoFooter=1;function add(){document.querySelectorAll('[role=dialog]').forEach(function(d){var t=d.textContent||'';if((t.indexOf('Settings')>-1||t.indexOf('\\u09b8\\u09c7\\u099f\\u09bf\\u0982\\u09b8')>-1)&&!d.querySelector('#uno-version-footer')){var f=document.createElement('div');f.id='uno-version-footer';f.textContent='Version 2.2 \\u2022 Mosaraf Hossen Rabin';f.style.cssText='text-align:center;padding:14px 8px 4px;font-size:12px;opacity:.75';d.appendChild(f);}});}new MutationObserver(add).observe(document.documentElement,{childList:true,subtree:true});add();})()"
inject = 'new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable(){public void run(){try{web.evaluateJavascript("' + footer_js + '",null);}catch(Exception e){} new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(this,3000);}},2000); web.loadUrl('
assert "web.loadUrl(" in s, "loadUrl anchor missing"
s = s.replace("web.loadUrl(", inject, 1)
p.write_text(s)

g = pathlib.Path("android/app/build.gradle")
t = g.read_text()
t = re.sub(r"versionCode\s+\d+", "versionCode 12", t)
t = re.sub(r'versionName\s+"[^"]*"', 'versionName "2.2"', t)
deps = "implementation 'androidx.credentials:credentials:1.3.0'\n    implementation 'androidx.credentials:credentials-play-services-auth:1.3.0'\n    implementation 'com.google.android.libraries.identity.googleid:googleid:1.1.1'\n    "
if "androidx.credentials:credentials" not in t:
    if "dependencies {" in t:
        t = t.replace("dependencies {", "dependencies {\n    " + deps, 1)
    else:
        t += "\ndependencies {\n    " + deps + "}\n"
g.write_text(t)
print("google credential patch applied")
