insert into agencies (id, name, slug) values
('00000000-0000-0000-0000-000000000001','Nexpulse Dynamics','nexpulse');

insert into clients (id, agency_id, name, industry) values
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Stanbic Bank','Banking'),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Sting Energy','FMCG');

insert into campaigns (id, agency_id, client_id, name, start_date, end_date, contract_value) values
('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Stanbic SME Roadshow', current_date, current_date + 14, 2500000);

insert into campaign_locations (id, campaign_id, name, address, latitude, longitude, geofence_radius_m) values
('30000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Two Rivers Mall','Nairobi',-1.2228,36.8035,120);

insert into talent (id, agency_id, full_name, phone, height_cm, languages, skills, tier) values
('40000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Amina Wanjiku','254700000001',172,'{English,Swahili}','{Ushering,Promotions}','gold'),
('40000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','Brian Otieno','254700000002',180,'{English,Swahili}','{Ushering,Logistics}','standard');

