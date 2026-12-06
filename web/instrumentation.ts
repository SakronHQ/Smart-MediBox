export async function register(){
  if(process.env.NEXT_RUNTIME==="nodejs" && process.env.NEXT_PHASE!=="phase-production-build"){
    const {startNotifications}=await import("./lib/server/push-worker");startNotifications();
  }
}
