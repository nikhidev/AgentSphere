export default {
  output:"standalone",devIndicators:false,
  async rewrites(){return [{source:"/api/:path*",destination:(process.env.AGENT_API_URL ?? "http://127.0.0.1:44281")+"/api/:path*"}];}
};
