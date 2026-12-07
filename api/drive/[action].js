'use strict';
const {handle}=require('../../server/drive-backup.cjs');
module.exports=(req,res)=>handle(String(req.query?.action||''),req,res);
